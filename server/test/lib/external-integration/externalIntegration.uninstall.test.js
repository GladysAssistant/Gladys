const fs = require('fs');
const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { assert: sinonAssert, fake } = sinon;

const db = require('../../../models');
const Device = require('../../../lib/device');
const ServiceManager = require('../../../lib/service');
const Job = require('../../../lib/job');
const { NotFoundError, BadParameters } = require('../../../utils/coreErrors');
const { SERVICE_STATUS, SYSTEM_VARIABLE_NAMES } = require('../../../utils/constants');
const { generateIntegrationToken } = require('../../../utils/integrationToken');
const {
  buildSupervisor,
  seedExternalService,
  TEST_AI_MANIFEST,
  TEST_JWT_SECRET,
  TEST_MANIFEST,
  TEST_CONTAINERS_MANIFEST,
} = require('./testUtils.test');

describe('externalIntegration.uninstall', () => {
  afterEach(() => {
    sinon.restore();
  });

  it('should remove container, devices, variables and the service row', async () => {
    const service = await seedExternalService();
    const { externalIntegration, system, device, stateManager, variable, event } = buildSupervisor();
    externalIntegration.registerProxyService(service);
    externalIntegration.discoveredDevices.set(service.id, []);
    const connection = { terminate: fake.returns(null) };
    externalIntegration.connections.set(service.id, connection);
    await db.Device.create({
      service_id: service.id,
      name: 'Test device',
      selector: 'ext-test-device',
      external_id: `ext:${service.selector}:test`,
    });
    await variable.setValue('LATITUDE', '48.85', service.id);
    const calendar = await db.Calendar.create({
      name: 'Integration calendar',
      description: '',
      selector: 'ext-test-integration-calendar',
      user_id: '0cd30aef-9c4e-4a23-88e3-3547971296e5',
      service_id: service.id,
      external_id: `ext:${service.selector}:john:primary`,
    });
    await db.CalendarEvent.create({
      name: 'Integration event',
      selector: 'ext-test-integration-event',
      calendar_id: calendar.id,
      start: '2026-08-14T09:00:00.000Z',
      external_id: `ext:${service.selector}:john:uid-1`,
    });

    await externalIntegration.uninstall(service.selector);

    sinonAssert.calledWith(system.removeContainer, 'container-1', { force: true });
    sinonAssert.calledOnce(connection.terminate);
    sinonAssert.calledWith(device.destroy, 'ext-test-device');
    const variables = await db.Variable.findAll({ where: { service_id: service.id } });
    expect(variables).to.have.lengthOf(0);
    // calendars are removed explicitly, and their events with them
    const calendars = await db.Calendar.findAll({ where: { service_id: service.id } });
    expect(calendars).to.have.lengthOf(0);
    const events = await db.CalendarEvent.findAll({ where: { calendar_id: calendar.id } });
    expect(events).to.have.lengthOf(0);
    // and their previous viewers are notified
    const calendarPushes = event.emit
      .getCalls()
      .filter((call) => call.args[0] === 'websocket.send')
      .filter((call) => call.args[1].type === 'calendar.updated');
    expect(calendarPushes).to.have.lengthOf(1);
    expect(calendarPushes[0].args[1].payload).to.deep.equal({
      calendar_selectors: ['ext-test-integration-calendar'],
    });
    const serviceInDb = await db.Service.findOne({ where: { id: service.id } });
    expect(serviceInDb).to.equal(null);
    expect(stateManager.get('service', service.name)).to.equal(null);
    expect(stateManager.get('serviceById', service.id)).to.equal(null);
    expect(externalIntegration.discoveredDevices.has(service.id)).to.equal(false);
  });

  it('should keep the private calendars of the uninstalled integration out of the broadcast', async () => {
    const service = await seedExternalService();
    const { externalIntegration, event } = buildSupervisor();
    const userId = '0cd30aef-9c4e-4a23-88e3-3547971296e5';
    await db.Calendar.create({
      name: 'Shared calendar',
      description: '',
      selector: 'ext-test-shared-calendar',
      user_id: userId,
      service_id: service.id,
      shared: true,
      external_id: `ext:${service.selector}:john:shared`,
    });
    await db.Calendar.create({
      name: 'Private calendar',
      description: '',
      selector: 'ext-test-private-calendar',
      user_id: userId,
      service_id: service.id,
      external_id: `ext:${service.selector}:john:private`,
    });

    await externalIntegration.uninstall(service.selector);

    const updatedCalls = (channel) =>
      event.emit
        .getCalls()
        .filter((call) => call.args[0] === channel)
        .filter((call) => call.args[1].type === 'calendar.updated');
    // the shared one goes to everyone, the private one only to its owner
    const sendAllCalls = updatedCalls('websocket.send-all');
    expect(sendAllCalls).to.have.lengthOf(1);
    expect(sendAllCalls[0].args[1].payload).to.deep.equal({ calendar_selectors: ['ext-test-shared-calendar'] });
    const sendCalls = updatedCalls('websocket.send');
    expect(sendCalls).to.have.lengthOf(1);
    expect(sendCalls[0].args[1].payload).to.deep.equal({ calendar_selectors: ['ext-test-private-calendar'] });
    expect(sendCalls[0].args[1].userId).to.equal(userId);
  });

  it('should abort an in-flight pull of the images (restore case)', async () => {
    const service = await seedExternalService({ container_id: null });
    const { externalIntegration } = buildSupervisor();
    const controller = new AbortController();
    externalIntegration.imagePulls.set(service.id, controller);
    await externalIntegration.uninstall(service.selector);
    expect(controller.signal.aborted).to.equal(true);
    const serviceInDb = await db.Service.findOne({ where: { id: service.id } });
    expect(serviceInDb).to.equal(null);
  });

  it('should uninstall even when the container cannot be removed', async () => {
    const service = await seedExternalService();
    const { externalIntegration } = buildSupervisor({
      system: {
        removeContainer: fake.rejects(new Error('CANNOT_REMOVE')),
      },
    });
    externalIntegration.connections.set(service.id, {
      terminate: () => {
        throw new Error('CANNOT_TERMINATE');
      },
    });
    await externalIntegration.uninstall(service.selector);
    const serviceInDb = await db.Service.findOne({ where: { id: service.id } });
    expect(serviceInDb).to.equal(null);
  });

  it('should clear the camera rate-limit entries of the integration only', async () => {
    const service = await seedExternalService();
    const { externalIntegration } = buildSupervisor();
    externalIntegration.cameraImageRateLimits.set(`ext:${service.selector}:camera-1`, {
      count: 3,
      resetAt: Date.now() + 60 * 1000,
    });
    externalIntegration.cameraImageRateLimits.set('ext:ext-dev-other-integration:camera-1', {
      count: 1,
      resetAt: Date.now() + 60 * 1000,
    });
    await externalIntegration.uninstall(service.selector);
    expect(externalIntegration.cameraImageRateLimits.has(`ext:${service.selector}:camera-1`)).to.equal(false);
    expect(externalIntegration.cameraImageRateLimits.has('ext:ext-dev-other-integration:camera-1')).to.equal(true);
  });

  it('should throw on unknown integration', async () => {
    const { externalIntegration } = buildSupervisor();
    try {
      await externalIntegration.uninstall('ext-unknown');
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).to.be.instanceOf(NotFoundError);
    }
  });

  it('should remove the sub-containers, their network and the data folder', async () => {
    const service = await seedExternalService({ manifest: TEST_CONTAINERS_MANIFEST });
    const rm = fake.resolves(undefined);
    const originalRm = fs.promises.rm;
    fs.promises.rm = rm;
    try {
      const { externalIntegration, system } = buildSupervisor({
        system: { getContainers: fake.resolves([{ id: 'sub-1' }]) },
      });
      await externalIntegration.uninstall(service.selector);
      expect(system.removeNetwork.calledWith('gladys-int-ext-dev-open-meteo-demo')).to.equal(true);
      expect(rm.firstCall.args[0]).to.equal('/var/lib/gladysassistant/external-integrations/ext-dev-open-meteo-demo');
      expect(rm.firstCall.args[1]).to.deep.equal({ recursive: true, force: true });
    } finally {
      fs.promises.rm = originalRm;
    }
  });

  it('should remove the images of the integration and of its sub-containers', async () => {
    const service = await seedExternalService({ manifest: TEST_CONTAINERS_MANIFEST });
    const { externalIntegration, system } = buildSupervisor();

    await externalIntegration.uninstall(service.selector);

    sinonAssert.calledWith(system.removeImage, TEST_MANIFEST.docker_image);
    sinonAssert.calledWith(system.removeImage, 'eclipse-mosquitto:2.0.18');
    sinonAssert.calledWith(system.removeImage, 'ghcr.io/blakeblackshear/frigate:0.14.1');
  });

  it('should keep an image another installed integration still uses', async () => {
    const service = await seedExternalService({ manifest: TEST_CONTAINERS_MANIFEST });
    await seedExternalService({
      name: 'ext-dev-other',
      selector: 'ext-dev-other',
      docker_image: 'ghcr.io/john/other:1.0.0',
      manifest: { ...TEST_MANIFEST, containers: [{ name: 'mqtt', docker_image: 'eclipse-mosquitto:2.0.18' }] },
      container_id: 'container-2',
    });
    const { externalIntegration, system } = buildSupervisor();

    await externalIntegration.uninstall(service.selector);

    sinonAssert.neverCalledWith(system.removeImage, 'eclipse-mosquitto:2.0.18');
    sinonAssert.calledWith(system.removeImage, 'ghcr.io/blakeblackshear/frigate:0.14.1');
  });

  it('should uninstall even when the sub-containers and data folder cannot be removed', async () => {
    const service = await seedExternalService({ manifest: TEST_CONTAINERS_MANIFEST });
    const originalRm = fs.promises.rm;
    fs.promises.rm = fake.rejects(new Error('EACCES'));
    try {
      const { externalIntegration } = buildSupervisor({
        system: {
          getContainers: fake.rejects(new Error('CANNOT_LIST')),
        },
      });
      await externalIntegration.uninstall(service.selector);
      const serviceInDb = await db.Service.findOne({ where: { id: service.id } });
      expect(serviceInDb).to.equal(null);
    } finally {
      fs.promises.rm = originalRm;
    }
  });
  describe('with a device which has too many states to be deleted at once', () => {
    const HEAVY_DEVICE = 'ext-heavy-device';
    const tooMuchStates = () => new BadParameters('12000 states in DB. Too much states!');
    const createDevice = (service, selector) =>
      db.Device.create({
        service_id: service.id,
        name: selector,
        selector,
        external_id: `ext:${service.selector}:${selector}`,
      });
    // the real device.destroy deletes the device, or refuses one with a long history and
    // deletes it in the background: `refusals` is the number of times it refuses it
    const fakeDestroy = (refusals) => {
      let refused = 0;
      return fake(async (selector) => {
        if (selector === HEAVY_DEVICE && refused < refusals) {
          refused += 1;
          throw tooMuchStates();
        }
        await db.Device.destroy({ where: { selector } });
      });
    };

    it('should resolve at once, hide the integration, and remove its row once the device is deleted', async () => {
      const service = await seedExternalService({ manifest: TEST_CONTAINERS_MANIFEST });
      const { externalIntegration, system, device, stateManager, variable, event } = buildSupervisor();
      externalIntegration.registerProxyService(service);
      const heavyDevice = await createDevice(service, HEAVY_DEVICE);
      await createDevice(service, 'ext-light-device');
      await variable.setValue('LATITUDE', '48.85', service.id);
      device.destroy = fakeDestroy(1);
      // the background deletion of the device ends when the test says so
      let endBackgroundDeletion;
      device.waitForBackgroundDeletion = fake(
        () =>
          new Promise((resolve) => {
            endBackgroundDeletion = resolve;
          }),
      );
      const finishUninstall = sinon.spy(externalIntegration, 'finishUninstall');

      await externalIntegration.uninstall(service.selector);

      // everything but the row and the device being deleted is gone already
      sinonAssert.calledWith(system.removeContainer, 'container-1', { force: true });
      expect(await db.Device.findOne({ where: { selector: 'ext-light-device' } })).to.equal(null);
      expect(await db.Variable.findAll({ where: { service_id: service.id } })).to.have.lengthOf(0);
      expect(stateManager.get('service', service.name)).to.equal(null);
      sinonAssert.calledWith(device.waitForBackgroundDeletion, heavyDevice.id);
      // the row waits for the device, stopped, so that nothing starts the integration again
      const serviceInDb = await db.Service.findOne({ where: { id: service.id } });
      expect(serviceInDb.status).to.equal(SERVICE_STATUS.STOPPED);
      sinonAssert.calledWith(event.emit, 'websocket.send-all', {
        type: 'external-integration.status-changed',
        payload: { selector: service.selector, status: SERVICE_STATUS.STOPPED },
      });
      sinonAssert.notCalled(system.removeImage);
      // for the user, the integration is gone
      expect(await externalIntegration.get()).to.deep.equal([]);
      try {
        await externalIntegration.getBySelector(service.selector);
        throw new Error('should have thrown');
      } catch (e) {
        expect(e).to.be.instanceOf(NotFoundError);
      }

      await db.Device.destroy({ where: { id: heavyDevice.id } });
      endBackgroundDeletion();
      await finishUninstall.firstCall.returnValue;

      expect(await db.Service.findOne({ where: { id: service.id } })).to.equal(null);
      sinonAssert.calledWith(system.removeImage, TEST_MANIFEST.docker_image);
      expect(externalIntegration.uninstallsInProgress.size).to.equal(0);
    });

    it('should purge the history of the device before removing the row (real device manager)', async () => {
      const service = await seedExternalService();
      const { externalIntegration, stateManager, event } = buildSupervisor();
      const jobEvent = { emit: fake.returns(null), on: fake.returns(null) };
      const deviceManager = new Device(
        event,
        {},
        stateManager,
        new ServiceManager({}, stateManager),
        {},
        {},
        new Job(jobEvent),
      );
      deviceManager.MAX_NUMBER_OF_STATES_ALLOWED_TO_DELETE_DEVICE = 2;
      deviceManager.WAIT_TIME_BETWEEN_DEVICE_FEATURE_CLEAN_BATCH = 0;
      externalIntegration.device = deviceManager;
      const heavyDevice = await createDevice(service, HEAVY_DEVICE);
      const feature = await db.DeviceFeature.create({
        device_id: heavyDevice.id,
        name: 'Temperature',
        selector: `${HEAVY_DEVICE}-temperature`,
        external_id: `${heavyDevice.external_id}:temperature`,
        category: 'temperature-sensor',
        type: 'decimal',
        read_only: true,
        keep_history: true,
        has_feedback: false,
        min: -50,
        max: 100,
      });
      await db.duckDbBatchInsertState(feature.id, [
        { value: 19, created_at: new Date() },
        { value: 20, created_at: new Date() },
        { value: 21, created_at: new Date() },
      ]);
      const finishUninstall = sinon.spy(externalIntegration, 'finishUninstall');

      await externalIntegration.uninstall(service.selector);
      await finishUninstall.firstCall.returnValue;

      expect(await db.Device.findOne({ where: { id: heavyDevice.id } })).to.equal(null);
      const [{ count }] = await db.duckDbReadConnectionAllAsync(
        'SELECT COUNT(*) AS count FROM t_device_feature_state WHERE device_feature_id = ?',
        feature.id,
      );
      expect(Number(count)).to.equal(0);
      expect(await db.Service.findOne({ where: { id: service.id } })).to.equal(null);
    });

    it('should revoke the access of the integration while its devices are deleted', async () => {
      const service = await seedExternalService({ token_version: 3 });
      const { externalIntegration, device, system } = buildSupervisor();
      await createDevice(service, HEAVY_DEVICE);
      device.destroy = fakeDestroy(1);
      device.waitForBackgroundDeletion = fake(() => new Promise(() => {}));
      // the integration connects again before its container is removed
      const connection = { terminate: fake.returns(null) };
      system.removeContainer = fake(async () => {
        externalIntegration.connections.set(service.id, connection);
      });
      const token = generateIntegrationToken(service.id, 3, TEST_JWT_SECRET);

      await externalIntegration.uninstall(service.selector);

      sinonAssert.calledOnce(connection.terminate);
      expect(externalIntegration.connections.has(service.id)).to.equal(false);
      try {
        await externalIntegration.validateToken(token);
        throw new Error('should have thrown');
      } catch (e) {
        expect(e).to.have.property('message', 'INTEGRATION_TOKEN_REVOKED');
      }
    });

    it('should return the assistant to Gladys Plus without waiting for the devices', async () => {
      const service = await seedExternalService({ manifest: TEST_AI_MANIFEST });
      const { externalIntegration, device, variable } = buildSupervisor();
      await createDevice(service, HEAVY_DEVICE);
      device.destroy = fakeDestroy(1);
      device.waitForBackgroundDeletion = fake(() => new Promise(() => {}));
      await externalIntegration.setAiProvider(service.selector);

      await externalIntegration.uninstall(service.selector);

      expect(await db.Service.findOne({ where: { id: service.id } })).not.to.equal(null);
      expect(await variable.getValue(SYSTEM_VARIABLE_NAMES.AI_PROVIDER)).to.equal(null);
    });

    it('should show the integration again when it cannot be stopped, for a new try', async () => {
      const service = await seedExternalService();
      const { externalIntegration, device } = buildSupervisor();
      await createDevice(service, HEAVY_DEVICE);
      device.destroy = fakeDestroy(2);
      const saveStatus = sinon.stub(externalIntegration, 'saveStatus').rejects(new Error('DATABASE_LOCKED'));
      const finishUninstall = sinon.spy(externalIntegration, 'finishUninstall');
      try {
        await externalIntegration.uninstall(service.selector);
        throw new Error('should have thrown');
      } catch (e) {
        expect(e).to.have.property('message', 'DATABASE_LOCKED');
      }
      sinonAssert.notCalled(finishUninstall);
      expect(await externalIntegration.getBySelector(service.selector)).to.have.property('id', service.id);

      saveStatus.restore();
      await externalIntegration.uninstall(service.selector);
      await finishUninstall.firstCall.returnValue;
      expect(await db.Service.findOne({ where: { id: service.id } })).to.equal(null);
    });

    it('should delete again a device whose background deletion failed', async () => {
      const service = await seedExternalService();
      const { externalIntegration, device } = buildSupervisor();
      const heavyDevice = await createDevice(service, HEAVY_DEVICE);
      // refused by the uninstall, refused again after the first wait, deleted after the second
      device.destroy = fakeDestroy(2);
      const finishUninstall = sinon.spy(externalIntegration, 'finishUninstall');

      await externalIntegration.uninstall(service.selector);
      await finishUninstall.firstCall.returnValue;

      sinonAssert.calledTwice(device.waitForBackgroundDeletion);
      sinonAssert.alwaysCalledWith(device.waitForBackgroundDeletion, heavyDevice.id);
      expect(await db.Device.findOne({ where: { id: heavyDevice.id } })).to.equal(null);
      expect(await db.Service.findOne({ where: { id: service.id } })).to.equal(null);
      expect(externalIntegration.uninstallsInProgress.size).to.equal(0);
    });

    it('should give up, and show the integration again, stopped, when the device cannot be deleted', async () => {
      const service = await seedExternalService();
      const { externalIntegration, device, system } = buildSupervisor();
      const heavyDevice = await createDevice(service, HEAVY_DEVICE);
      device.destroy = fakeDestroy(Infinity);
      // a start under way when the integration was uninstalled arms its timer meanwhile
      device.waitForBackgroundDeletion = fake(async () => {
        externalIntegration.startupTimers.set(
          service.id,
          setTimeout(() => {}, 100000),
        );
      });
      const finishUninstall = sinon.spy(externalIntegration, 'finishUninstall');

      await externalIntegration.uninstall(service.selector);
      await finishUninstall.firstCall.returnValue;

      sinonAssert.calledThrice(device.waitForBackgroundDeletion);
      // no deletion is started after the last wait: nobody would remove the row after it
      sinonAssert.calledThrice(device.destroy);
      expect(await db.Device.findOne({ where: { id: heavyDevice.id } })).not.to.equal(null);
      sinonAssert.notCalled(system.removeImage);
      // uninstalling it again goes on where this one stopped
      expect(externalIntegration.uninstallsInProgress.size).to.equal(0);
      const integration = await externalIntegration.getBySelector(service.selector);
      expect(integration.status).to.equal(SERVICE_STATUS.STOPPED);
      expect(externalIntegration.startupTimers.size).to.equal(0);
    });

    it('should wait for the deletions already started when another device fails in a new round', async () => {
      const service = await seedExternalService();
      const { externalIntegration, device } = buildSupervisor();
      await createDevice(service, HEAVY_DEVICE);
      // first round: the background deletion fails. Second one: it starts again, then another
      // device cannot be deleted. Third one: everything goes
      const OTHER_DEVICE = 'ext-other-device';
      const destroy = fakeDestroy(2);
      let otherDeviceFailed = false;
      device.destroy = fake(async (selector) => {
        if (selector === OTHER_DEVICE && !otherDeviceFailed) {
          otherDeviceFailed = true;
          throw new Error('DATABASE_LOCKED');
        }
        await destroy(selector);
      });
      const hiddenDuringWaits = [];
      device.waitForBackgroundDeletion = fake(async () => {
        if (hiddenDuringWaits.length === 0) {
          await createDevice(service, OTHER_DEVICE);
        }
        hiddenDuringWaits.push(externalIntegration.uninstallsInProgress.has(service.id));
      });
      const finishUninstall = sinon.spy(externalIntegration, 'finishUninstall');

      await externalIntegration.uninstall(service.selector);
      await finishUninstall.firstCall.returnValue;

      expect(otherDeviceFailed).to.equal(true);
      // once for the first round, then once per device for the second one
      expect(hiddenDuringWaits).to.deep.equal([true, true, true]);
      expect(await db.Device.count({ where: { service_id: service.id } })).to.equal(0);
      expect(await db.Service.findOne({ where: { id: service.id } })).to.equal(null);
    });
  });

  it('should fail when a device cannot be deleted for another reason', async () => {
    const service = await seedExternalService();
    const { externalIntegration, device } = buildSupervisor();
    await db.Device.create({
      service_id: service.id,
      name: 'Test device',
      selector: 'ext-test-device',
      external_id: `ext:${service.selector}:test`,
    });
    device.destroy = fake.rejects(new Error('DATABASE_LOCKED'));
    try {
      await externalIntegration.uninstall(service.selector);
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).to.have.property('message', 'DATABASE_LOCKED');
    }
    expect(await db.Service.findOne({ where: { id: service.id } })).not.to.equal(null);
    expect(externalIntegration.uninstallsInProgress.size).to.equal(0);
  });
});

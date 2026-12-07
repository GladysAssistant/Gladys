const EventEmitter = require('events');
const { expect, assert } = require('chai');
const sinon = require('sinon').createSandbox();

const { fake } = sinon;
const Device = require('../../../lib/device');
const StateManager = require('../../../lib/state');
const Job = require('../../../lib/job');
const db = require('../../../models');

const event = new EventEmitter();
const job = new Job(event);

describe('Device.get', () => {
  let device;
  beforeEach(() => {
    const stateManager = new StateManager(event);
    const service = {
      getLocalServiceByName: fake.resolves({
        id: 'a810b8db-6d04-4697-bed3-c4b72c996279',
      }),
    };
    const variable = {
      getValue: fake.resolves('5'),
    };
    device = new Device(event, {}, stateManager, service, {}, variable, job);
  });
  it('should get devices', async () => {
    const devices = await device.get();
    expect(devices).to.be.instanceOf(Array);
  });
  it('should get devices filtered by service', async () => {
    const devices = await device.get({
      service: 'test-service',
    });
    expect(devices).to.be.instanceOf(Array);
  });
  it('should get devices with last_value_is_too_old', async () => {
    const devices = await device.get();
    expect(devices).to.be.instanceOf(Array);
    devices.forEach((oneDevice) => {
      oneDevice.features.forEach((feature) => {
        expect(feature).to.have.property('last_value_is_too_old');
      });
    });
  });
  it('should get devices with last_value_is_too_old', async () => {
    device.variable.getValue = fake.resolves(null);
    const devices = await device.get();
    expect(devices).to.be.instanceOf(Array);
    devices.forEach((oneDevice) => {
      oneDevice.features.forEach((feature) => {
        expect(feature).to.have.property('last_value_is_too_old');
      });
    });
  });
  it('should get devices filtered by service and name', async () => {
    const devices = await device.get({
      service: 'test-service',
      search: 'this name does not exist',
    });
    expect(devices)
      .to.be.instanceOf(Array)
      .and.have.lengthOf(0);
  });
  it('should search devices by name without the accents being required', async () => {
    await db.Device.create({
      id: '0d0d2bb5-8b6d-4f0c-8f3e-0c1a9d0f6b11',
      service_id: 'a810b8db-6d04-4697-bed3-c4b72c996279',
      name: 'Capteur P entrée',
      selector: 'capteur-p-entree',
      external_id: 'zigbee2mqtt:capteur P entrée',
    });
    await db.Device.create({
      id: '5c8e2a0d-3f9b-4b3e-9a61-7f2d4e1c8a22',
      service_id: 'a810b8db-6d04-4697-bed3-c4b72c996279',
      name: 'Prise télé',
      selector: 'prise-tele',
      external_id: 'prise-tele-external',
    });
    const searches = {
      entree: ['Capteur P entrée'],
      Entrée: ['Capteur P entrée'],
      ENTRÉE: ['Capteur P entrée'],
      tele: ['Prise télé'],
      'prise télé': ['Prise télé'],
      'PRISE TELE': ['Prise télé'],
    };
    // paginated like the device list of an integration (Zigbee2mqtt), which nests the search in a subquery
    await Promise.all(
      Object.entries(searches).map(async ([search, names]) => {
        const devices = await device.get({ service: 'test-service', search, take: 20, skip: 0 });
        expect(devices.map((oneDevice) => oneDevice.name)).to.deep.equal(names);
      }),
    );
  });
  it('should search devices by external_id without the accents being required', async () => {
    await db.Device.create({
      id: '9a4f1e7c-2b6d-4c8a-b3e5-1d7f9c2a6e33',
      service_id: 'a810b8db-6d04-4697-bed3-c4b72c996279',
      name: 'Living room lamp',
      selector: 'living-room-lamp',
      external_id: 'zigbee2mqtt:lampe séjour',
    });
    const devices = await device.get({ service: 'test-service', search: 'sejour' });
    expect(devices.map((oneDevice) => oneDevice.name)).to.deep.equal(['Living room lamp']);
  });
  it('should still find a device by its name typed in full, with accents the search does not fold', async () => {
    // a capital with an accent and ó are not in the accents removed from the columns
    await db.Device.create({
      id: '3e7b5d1a-6c2f-4a9e-8b14-2f6d9a0c7e44',
      service_id: 'a810b8db-6d04-4697-bed3-c4b72c996279',
      name: 'École',
      selector: 'ecole',
      external_id: 'school-1',
    });
    await db.Device.create({
      id: '7d2c9f4b-1a8e-4e6b-9c35-8a1f3b6d2e55',
      service_id: 'a810b8db-6d04-4697-bed3-c4b72c996279',
      name: 'habitación',
      selector: 'habitacion',
      external_id: 'room-1',
    });
    const searches = {
      École: ['École'],
      habitación: ['habitación'],
    };
    await Promise.all(
      Object.entries(searches).map(async ([search, names]) => {
        const devices = await device.get({ service: 'test-service', search, take: 20, skip: 0 });
        expect(devices.map((oneDevice) => oneDevice.name)).to.deep.equal(names);
      }),
    );
  });
  it('should get devices filtered by model', async () => {
    const devices = await device.get({
      model: 'my-unknown-model',
    });
    expect(devices)
      .to.be.instanceOf(Array)
      .and.have.lengthOf(0);
  });
  it('should get devices filtered by device_feature_category', async () => {
    const devices = await device.get({
      device_feature_category: 'my-unknown-category',
    });
    expect(devices)
      .to.be.instanceOf(Array)
      .and.have.lengthOf(0);
  });
  it('should get devices filtered by device_feature_categories', async () => {
    const devices = await device.get({
      device_feature_categories: ['temperature-sensor', 'humidity-sensor'],
    });
    expect(devices).to.be.instanceOf(Array);
    // Verify that features are filtered
    devices.forEach((oneDevice) => {
      oneDevice.features.forEach((feature) => {
        expect(feature.category).to.be.oneOf(['temperature-sensor', 'humidity-sensor']);
      });
    });
  });
  it('should get devices filtered by device_feature_type', async () => {
    const devices = await device.get({
      device_feature_type: 'my-unknown-type',
    });
    expect(devices)
      .to.be.instanceOf(Array)
      .and.have.lengthOf(0);
  });
  it('should get devices filtered by device_feature_selectors', async () => {
    const devices = await device.get({
      device_feature_selectors: 'test-device-feature,test-camera-image',
    });
    expect(devices)
      .to.be.instanceOf(Array)
      .and.have.lengthOf(2);
  });
  it('should return 0 device (take=0)', async () => {
    const devices = await device.get({
      take: 0,
    });
    expect(devices)
      .to.be.instanceOf(Array)
      .and.have.lengthOf(0);
  });
  it('should not return the camera image in last_value_string', async () => {
    const cameraFeature = await db.DeviceFeature.findOne({ where: { category: 'camera', type: 'image' } });
    await cameraFeature.update({ last_value_string: 'data:image/png;base64,AAAA' });
    const devices = await device.get();
    const features = devices.reduce((acc, oneDevice) => acc.concat(oneDevice.features), []);
    const cameraFeatures = features.filter((f) => f.category === 'camera' && f.type === 'image');
    expect(cameraFeatures).to.have.length.greaterThan(0);
    cameraFeatures.forEach((f) => {
      expect(f.last_value_string).to.equal(null);
      expect(f).to.have.property('last_value_changed');
    });
    const stored = await db.DeviceFeature.findOne({ where: { id: cameraFeature.id } });
    expect(stored.last_value_string).to.equal('data:image/png;base64,AAAA');
  });
  it('should throw not found error', async () => {
    const stateManager = new StateManager(event);
    const service = {
      getLocalServiceByName: fake.resolves(null),
    };
    const deviceBroken = new Device(event, {}, stateManager, service, {}, {}, job);
    const promise = deviceBroken.get({
      service: 'not-found-service',
    });
    return assert.isRejected(promise);
  });
});

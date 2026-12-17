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
  it('should search devices by name without regard to case or accents', async () => {
    // the names of the review of the pull request (lowercase and capital accents, Spanish,
    // ligature), and German
    const names = [
      'Capteur P entrée',
      'Éclairage salon',
      'École',
      'Habitación',
      'Iluminación cocina',
      'Cœur de maison',
      'Küchenlicht Straßenseite',
    ];
    await Promise.all(
      names.map((name, index) =>
        db.Device.create({
          service_id: 'a810b8db-6d04-4697-bed3-c4b72c996279',
          name,
          selector: `search-device-${index}`,
          external_id: `search-device-${index}`,
        }),
      ),
    );
    const searches = {
      entree: ['Capteur P entrée'],
      ENTRÉE: ['Capteur P entrée'],
      Éclairage: ['Éclairage salon'],
      salon: ['Éclairage salon'],
      eclairage: ['Éclairage salon'],
      éclairage: ['Éclairage salon'],
      ecole: ['École'],
      école: ['École'],
      École: ['École'],
      habitacion: ['Habitación'],
      habitación: ['Habitación'],
      iluminacion: ['Iluminación cocina'],
      coeur: ['Cœur de maison'],
      cœur: ['Cœur de maison'],
      kuchenlicht: ['Küchenlicht Straßenseite'],
      strassenseite: ['Küchenlicht Straßenseite'],
      straßenseite: ['Küchenlicht Straßenseite'],
    };
    // paginated like the device list of an integration (Zigbee2mqtt)
    await Promise.all(
      Object.entries(searches).map(async ([search, expectedNames]) => {
        const devices = await device.get({ service: 'test-service', search, take: 20, skip: 0 });
        expect(
          devices.map((oneDevice) => oneDevice.name),
          search,
        ).to.deep.equal(expectedNames);
      }),
    );
  });
  it('should only read the devices of the service when searching in a service', async () => {
    const findAll = sinon.spy(db.Device, 'findAll');
    try {
      await device.get({ service: 'test-service', search: 'test', take: 20, skip: 0 });
      // first query: the devices the search compares
      expect(findAll.firstCall.args[0].where).to.deep.equal({ service_id: 'a810b8db-6d04-4697-bed3-c4b72c996279' });
      findAll.resetHistory();
      await device.get({ search: 'test' });
      expect(findAll.firstCall.args[0].where).to.deep.equal({});
    } finally {
      findAll.restore();
    }
  });
  it('should search devices by external_id without regard to accents', async () => {
    await db.Device.create({
      service_id: 'a810b8db-6d04-4697-bed3-c4b72c996279',
      name: 'Living room lamp',
      selector: 'living-room-lamp',
      external_id: 'zigbee2mqtt:lampe séjour',
    });
    const devices = await device.get({ service: 'test-service', search: 'sejour' });
    expect(devices.map((oneDevice) => oneDevice.name)).to.deep.equal(['Living room lamp']);
  });
  it('should search a device whose name stores an accent apart from its letter', async () => {
    await db.Device.create({
      service_id: 'a810b8db-6d04-4697-bed3-c4b72c996279',
      // "e" followed by the combining acute accent (decomposed form)
      name: 'Porte entrée',
      selector: 'porte-entree',
      external_id: 'door-1',
    });
    const devices = await device.get({ search: 'entrée' });
    expect(devices.map((oneDevice) => oneDevice.name)).to.deep.equal(['Porte entrée']);
  });
  it('should search "%" and "_" as plain characters', async () => {
    await db.Device.create({
      service_id: 'a810b8db-6d04-4697-bed3-c4b72c996279',
      name: 'sonoff_pow',
      selector: 'sonoff-pow',
      external_id: 'sonoff-pow-external',
    });
    await db.Device.create({
      service_id: 'a810b8db-6d04-4697-bed3-c4b72c996279',
      name: 'sonoffXpow',
      selector: 'sonoffxpow',
      external_id: 'sonoffxpow-external',
    });
    const devices = await device.get({ search: 'sonoff_pow' });
    expect(devices.map((oneDevice) => oneDevice.name)).to.deep.equal(['sonoff_pow']);
    const devicesWithPercent = await device.get({ search: '%' });
    expect(devicesWithPercent).to.deep.equal([]);
  });
  it('should search a parameter repeated in the query string without failing', async () => {
    // ?search=test&search=device comes as an array: it is searched as "test,device"
    const devices = await device.get({ search: ['test', 'device'] });
    expect(devices).to.deep.equal([]);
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

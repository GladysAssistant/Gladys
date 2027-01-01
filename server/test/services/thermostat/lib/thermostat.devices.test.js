const { expect } = require('chai');
const sinon = require('sinon').createSandbox();
const proxyquire = require('proxyquire').noCallThru();

const { fake, assert } = sinon;

const { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } = require('../../../../utils/constants');
const { BadParameters } = require('../../../../utils/coreErrors');

const stubLogger = {
  '../../../utils/logger': {
    debug: fake.returns(null),
    info: fake.returns(null),
    warn: fake.returns(null),
  },
};

const { createDevice } = proxyquire('../../../../services/thermostat/lib/thermostat.createDevice', stubLogger);
const { getDevices } = proxyquire('../../../../services/thermostat/lib/thermostat.getDevices', stubLogger);
const { postDelete } = proxyquire('../../../../services/thermostat/lib/thermostat.postDelete', stubLogger);

const setpointFeature = {
  name: 'Thermostat Salon',
  external_id: 'thermostat:salon:target-temperature',
  category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
  type: DEVICE_FEATURE_TYPES.THERMOSTAT.TARGET_TEMPERATURE,
};

describe('thermostat.getDevices', () => {
  it('should only ask for the devices of this service', async () => {
    const handler = { gladys: { device: { get: fake.resolves([]) } }, getDevices };

    await handler.getDevices();

    assert.calledWith(handler.gladys.device.get, { service: 'thermostat' });
  });

  it('should forward the search and order filters', async () => {
    const handler = { gladys: { device: { get: fake.resolves([]) } }, getDevices };

    await handler.getDevices({ search: 'salon', order_dir: 'desc' });

    assert.calledWith(handler.gladys.device.get, { service: 'thermostat', search: 'salon', order_dir: 'desc' });
  });

  it('should leave out an empty search or order', async () => {
    const handler = { gladys: { device: { get: fake.resolves([]) } }, getDevices };

    await handler.getDevices({ search: '', order_dir: '' });

    assert.calledWith(handler.gladys.device.get, { service: 'thermostat' });
  });

  it('should return the devices found', async () => {
    const devices = [{ selector: 'my-thermostat' }];
    const handler = { gladys: { device: { get: fake.resolves(devices) } }, getDevices };

    expect(await handler.getDevices()).to.deep.equal(devices);
  });
});

// A thermostat now carries its state on features: the setpoint plus preset,
// active preset, mode and operating-state, built by the integration rather than taken from the
// payload.
const featureTypes = (created) => created.features.map((feature) => feature.type);

describe('thermostat.createDevice', () => {
  const buildHandler = () => ({
    gladys: { device: { get: fake.resolves([]), create: fake((device) => Promise.resolve(device)) } },
    serviceId: 'service-id',
    invalidateDeviceCaches: fake.returns(null),
    createDevice,
  });

  it('should create the device on this service', async () => {
    const handler = buildHandler();

    const created = await handler.createDevice({ name: 'Salon', features: [setpointFeature] });

    expect(created.service_id).to.equal('service-id');
    expect(created.name).to.equal('Salon');
  });

  it('should name the state features after the external_id, not the selector', async () => {
    // The regression that renamed preset, mode and operating-state on the first
    // edit: keyed on the selector, they were built on the external_id at create
    // time (no selector yet) and on the slug of it afterwards, so the first save
    // deleted and recreated them — losing the preset and mode the user had set,
    // their history, and breaking the scenes that pointed at them.
    const handler = buildHandler();

    const created = await handler.createDevice({
      name: 'Salon',
      external_id: 'thermostat:salon-1790516383228',
      features: [setpointFeature],
    });

    const presetFeature = created.features.find((f) => f.type === DEVICE_FEATURE_TYPES.THERMOSTAT.PRESET);
    expect(presetFeature.external_id).to.equal('thermostat:salon-1790516383228:preset');
  });

  it('should carry the preset in force on a read-only feature', async () => {
    // The external_id is the one the migration gives the thermostats created
    // before this feature existed: their next save matches it instead of adding
    // a second one.
    const handler = buildHandler();

    const created = await handler.createDevice({
      name: 'Salon',
      external_id: 'thermostat:salon',
      features: [setpointFeature],
    });

    const activePreset = created.features.find((f) => f.type === DEVICE_FEATURE_TYPES.THERMOSTAT.ACTIVE_PRESET);
    expect(activePreset.external_id).to.equal('thermostat:salon:active-preset');
    expect(activePreset.read_only).to.equal(true);
    expect(activePreset.min).to.equal(0);
    expect(activePreset.max).to.equal(5);
  });

  it('should keep the same state feature ids once the device has a selector', async () => {
    // The second save of the same device: the selector now exists, and it must
    // change nothing.
    const handler = buildHandler();
    const device = {
      name: 'Salon',
      external_id: 'thermostat:salon-1790516383228',
      features: [setpointFeature],
    };

    const onCreate = await handler.createDevice(device);
    // A save with a selector is an edit: it reads the device as it stands to
    // carry the runtime params over.
    handler.gladys.device.get = fake.resolves([{ selector: 'salon', params: [] }]);
    const onEdit = await handler.createDevice({ ...device, selector: 'salon' });

    const ids = (created) => created.features.map((feature) => feature.external_id);
    expect(ids(onEdit)).to.deep.equal(ids(onCreate));
  });

  it('should refuse a device without a setpoint feature', async () => {
    const handler = buildHandler();

    let error = null;
    try {
      await handler.createDevice({ name: 'Salon', features: [] });
    } catch (e) {
      error = e;
    }

    expect(error).to.not.equal(null);
    expect(error.message).to.contain('target-temperature');
    assert.notCalled(handler.gladys.device.create);
  });

  it('should save the setpoint with feedback, so the core keeps the clamped value', async () => {
    const created = await buildHandler().createDevice({
      name: 'Salon',
      features: [{ ...setpointFeature, has_feedback: false }],
    });

    const setpoint = created.features.find((feature) => feature.type === 'target-temperature');
    expect(setpoint.has_feedback).to.equal(true);
  });

  it('should refuse an inverted temperature range', async () => {
    const handler = buildHandler();

    let error = null;
    try {
      await handler.createDevice({
        name: 'Salon',
        features: [setpointFeature],
        params: [
          { name: 'THERMOSTAT_MIN_TEMP', value: '25' },
          { name: 'THERMOSTAT_MAX_TEMP', value: '8' },
        ],
      });
    } catch (e) {
      error = e;
    }

    expect(error).to.be.instanceOf(BadParameters);
    assert.notCalled(handler.gladys.device.create);
  });

  it('should refuse a temperature range with no width', async () => {
    const handler = buildHandler();

    let error = null;
    try {
      await handler.createDevice({
        name: 'Salon',
        features: [setpointFeature],
        params: [
          { name: 'THERMOSTAT_MIN_TEMP', value: '20' },
          { name: 'THERMOSTAT_MAX_TEMP', value: '20' },
        ],
      });
    } catch (e) {
      error = e;
    }

    expect(error).to.be.instanceOf(BadParameters);
    assert.notCalled(handler.gladys.device.create);
  });

  it('should accept a single bound within the default range, or a bound that is no number', async () => {
    const created = await buildHandler().createDevice({
      name: 'Salon',
      features: [setpointFeature],
      params: [
        { name: 'THERMOSTAT_MIN_TEMP', value: '25' },
        { name: 'THERMOSTAT_MAX_TEMP', value: '' },
      ],
    });

    expect(created.name).to.equal('Salon');
  });

  // Saved, the minimum was compared with the default maximum and dropped for
  // the default range everywhere, without a word.
  it('should refuse a single bound beyond the default other bound', async () => {
    const handler = buildHandler();

    let error = null;
    try {
      await handler.createDevice({
        name: 'Salon',
        features: [setpointFeature],
        params: [{ name: 'THERMOSTAT_MIN_TEMP', value: '40' }],
      });
    } catch (e) {
      error = e;
    }

    expect(error).to.be.instanceOf(BadParameters);
    expect(error.message).to.contain('40');
    assert.notCalled(handler.gladys.device.create);
  });

  it('should compare a single bound with the default in the thermostat unit', async () => {
    const created = await buildHandler().createDevice({
      name: 'Salon',
      features: [setpointFeature],
      params: [
        { name: 'THERMOSTAT_TEMP_UNIT', value: 'F' },
        { name: 'THERMOSTAT_MIN_TEMP', value: '50' },
      ],
    });

    expect(created.name).to.equal('Salon');
  });

  it('should drop features that are not a thermostat setpoint', async () => {
    const handler = buildHandler();

    const created = await handler.createDevice({
      name: 'Salon',
      features: [{ category: 'light', type: 'binary' }, setpointFeature],
    });

    expect(featureTypes(created)).to.deep.equal([
      'target-temperature',
      'preset',
      'active-preset',
      'mode',
      'operating-state',
    ]);
  });

  it('should keep a single setpoint feature', async () => {
    const handler = buildHandler();

    const created = await handler.createDevice({
      name: 'Salon',
      features: [setpointFeature, { ...setpointFeature, external_id: 'second' }],
    });

    expect(featureTypes(created).filter((type) => type === 'target-temperature')).to.have.lengthOf(1);
  });

  it('should keep a live hold across a save', async () => {
    // `device.create` deletes every param the payload leaves out, and the edit
    // form knows nothing about the hold: without carrying it over, saving the
    // form would drop it and the next pass would overwrite the setpoint the user
    // had just chosen.
    const handler = buildHandler();
    handler.gladys.device.get = fake.resolves([
      {
        selector: 'living-room',
        params: [
          { name: 'THERMOSTAT_MANUAL_SETPOINT', value: '21.5' },
          { name: 'THERMOSTAT_MANUAL_UNTIL', value: '1700000000000' },
        ],
      },
    ]);

    const created = await handler.createDevice({ name: 'Salon', selector: 'living-room', features: [setpointFeature] });

    const names = created.params.map((param) => param.name);
    expect(names).to.include('THERMOSTAT_MANUAL_SETPOINT');
    expect(names).to.include('THERMOSTAT_MANUAL_UNTIL');
    expect(created.params.find((param) => param.name === 'THERMOSTAT_MANUAL_SETPOINT').value).to.equal('21.5');
  });

  // Wiped by a save, a stop made on the unit was never lifted at the next point.
  it('should carry the end of a stop made on the unit over a save', async () => {
    const handler = buildHandler();
    handler.gladys.device.get = fake.resolves([
      { selector: 'living-room', params: [{ name: 'THERMOSTAT_REMOTE_STOP_UNTIL', value: '1792000000000' }] },
    ]);

    const created = await handler.createDevice({ name: 'Salon', selector: 'living-room', features: [setpointFeature] });

    expect(created.params.find((param) => param.name === 'THERMOSTAT_REMOTE_STOP_UNTIL').value).to.equal(
      '1792000000000',
    );
  });

  it('should let the caller clear a hold explicitly', async () => {
    const handler = buildHandler();
    handler.gladys.device.get = fake.resolves([
      { selector: 'living-room', params: [{ name: 'THERMOSTAT_MANUAL_SETPOINT', value: '21.5' }] },
    ]);

    const created = await handler.createDevice({
      name: 'Salon',
      selector: 'living-room',
      features: [setpointFeature],
      params: [{ name: 'THERMOSTAT_MANUAL_SETPOINT', value: '' }],
    });

    expect(created.params.find((param) => param.name === 'THERMOSTAT_MANUAL_SETPOINT').value).to.equal('');
  });

  it('should not carry a hold the caller did not have', async () => {
    // The device exists but carries no hold: nothing to preserve.
    const handler = buildHandler();
    handler.gladys.device.get = fake.resolves([{ selector: 'living-room', params: [] }]);

    const created = await handler.createDevice({ name: 'Salon', selector: 'living-room', features: [setpointFeature] });

    expect(created.params.map((param) => param.name)).to.not.include('THERMOSTAT_MANUAL_SETPOINT');
  });

  it('should carry only the hold params the device actually has', async () => {
    // A setpoint held with no expiry — the permanent hold of a thermostat that
    // follows no schedule: only the one param is carried.
    const handler = buildHandler();
    handler.gladys.device.get = fake.resolves([
      { selector: 'living-room', params: [{ name: 'THERMOSTAT_MANUAL_SETPOINT', value: '19' }] },
    ]);

    const created = await handler.createDevice({ name: 'Salon', selector: 'living-room', features: [setpointFeature] });

    const names = created.params.map((param) => param.name);
    expect(names).to.include('THERMOSTAT_MANUAL_SETPOINT');
    expect(names).to.not.include('THERMOSTAT_MANUAL_UNTIL');
  });

  it('should survive a device that cannot be read back', async () => {
    const handler = buildHandler();
    handler.gladys.device.get = fake.resolves(null);

    const created = await handler.createDevice({ name: 'Salon', selector: 'living-room', features: [setpointFeature] });

    expect(created.name).to.equal('Salon');
  });

  it('should carry no hold onto a device being created', async () => {
    const handler = buildHandler();
    handler.gladys.device.get = fake.resolves([
      { selector: 'someone-else', params: [{ name: 'THERMOSTAT_MANUAL_SETPOINT', value: '21.5' }] },
    ]);

    // No selector yet: there is nothing of its own to carry over, and another
    // device's hold must not leak onto it.
    const created = await handler.createDevice({ name: 'Salon', features: [setpointFeature] });

    expect(created.params.map((param) => param.name)).to.not.include('THERMOSTAT_MANUAL_SETPOINT');
  });

  it('should drop params outside the thermostat namespace', async () => {
    const handler = buildHandler();

    const created = await handler.createDevice({
      name: 'Salon',
      features: [setpointFeature],
      params: [
        { name: 'THERMOSTAT_SWITCH_FEATURE', value: 'heater-switch' },
        { name: 'SOMETHING_ELSE', value: 'nope' },
      ],
    });

    expect(created.params).to.deep.equal([{ name: 'THERMOSTAT_SWITCH_FEATURE', value: 'heater-switch' }]);
  });

  it('should not forward unknown top-level fields', async () => {
    const handler = buildHandler();

    const created = await handler.createDevice({
      name: 'Salon',
      features: [setpointFeature],
      activeSchedule: 'my-schedule',
    });

    expect(created).to.not.have.property('activeSchedule');
  });

  it('should tolerate a device without params', async () => {
    const handler = buildHandler();

    const created = await handler.createDevice({ name: 'Salon', features: [setpointFeature] });

    expect(created.params).to.deep.equal([]);
  });

  it('should keep the min/max, unit and manual duration params the form owns', async () => {
    const handler = buildHandler();

    const created = await handler.createDevice({
      name: 'Salon',
      features: [setpointFeature],
      params: [
        { name: 'THERMOSTAT_MIN_TEMP', value: '5' },
        { name: 'THERMOSTAT_MAX_TEMP', value: '35' },
        { name: 'THERMOSTAT_TEMP_UNIT', value: 'C' },
        { name: 'THERMOSTAT_MANUAL_DURATION', value: '45' },
      ],
    });

    expect(created.params.map((param) => param.name)).to.have.members([
      'THERMOSTAT_MIN_TEMP',
      'THERMOSTAT_MAX_TEMP',
      'THERMOSTAT_TEMP_UNIT',
      'THERMOSTAT_MANUAL_DURATION',
    ]);
  });

  // A pilot-wire heater only heats and is never pulsed within a cycle (C.1.1):
  // a client writing the params directly cannot save it otherwise.
  const paramValue = (created, name) => created.params.find((param) => param.name === name).value;

  it('should save a pilot-wire thermostat on heating and hysteresis', async () => {
    const handler = buildHandler();

    const created = await handler.createDevice({
      name: 'Bureau',
      features: [setpointFeature],
      params: [
        { name: 'THERMOSTAT_PILOT_WIRE_FEATURE', value: 'heater-pilot-wire' },
        { name: 'THERMOSTAT_MODE', value: 'cooling' },
        { name: 'THERMOSTAT_CONTROL_TYPE', value: 'tpi' },
      ],
    });

    expect(paramValue(created, 'THERMOSTAT_MODE')).to.equal('heating');
    expect(paramValue(created, 'THERMOSTAT_CONTROL_TYPE')).to.equal('hysteresis');
  });

  it('should leave the mode and control type alone without a pilot wire', async () => {
    const handler = buildHandler();

    const created = await handler.createDevice({
      name: 'Bureau',
      features: [setpointFeature],
      params: [
        { name: 'THERMOSTAT_PILOT_WIRE_FEATURE', value: '' },
        { name: 'THERMOSTAT_MODE', value: 'cooling' },
        { name: 'THERMOSTAT_CONTROL_TYPE', value: 'tpi' },
      ],
    });

    expect(paramValue(created, 'THERMOSTAT_MODE')).to.equal('cooling');
    expect(paramValue(created, 'THERMOSTAT_CONTROL_TYPE')).to.equal('tpi');
  });

  it('should keep a heating pilot-wire thermostat as it is', async () => {
    const handler = buildHandler();

    const created = await handler.createDevice({
      name: 'Bureau',
      features: [setpointFeature],
      params: [
        { name: 'THERMOSTAT_PILOT_WIRE_FEATURE', value: 'heater-pilot-wire' },
        { name: 'THERMOSTAT_MODE', value: 'heating' },
        { name: 'THERMOSTAT_CONTROL_TYPE', value: 'hysteresis' },
      ],
    });

    expect(paramValue(created, 'THERMOSTAT_MODE')).to.equal('heating');
    expect(paramValue(created, 'THERMOSTAT_CONTROL_TYPE')).to.equal('hysteresis');
  });

  it('should keep the order each preset sends', async () => {
    const handler = buildHandler();

    const created = await handler.createDevice({
      name: 'Bureau',
      features: [setpointFeature],
      params: [
        { name: 'THERMOSTAT_TYPE', value: 'pilot-wire' },
        { name: 'THERMOSTAT_PILOT_WIRE_FEATURE', value: 'heater-pilot-wire' },
        { name: 'THERMOSTAT_PILOT_WIRE_ORDER_NIGHT', value: '2' },
      ],
    });

    expect(paramValue(created, 'THERMOSTAT_PILOT_WIRE_ORDER_NIGHT')).to.equal('2');
  });

  it('should leave the payload it was given untouched', async () => {
    const params = [
      { name: 'THERMOSTAT_PILOT_WIRE_FEATURE', value: 'heater-pilot-wire' },
      { name: 'THERMOSTAT_MODE', value: 'cooling' },
    ];

    await buildHandler().createDevice({ name: 'Bureau', features: [setpointFeature], params });

    expect(params[1].value).to.equal('cooling');
  });

  it('should drop the cached window selectors', async () => {
    const handler = buildHandler();

    await handler.createDevice({ name: 'Salon', features: [setpointFeature] });

    assert.calledOnce(handler.invalidateDeviceCaches);
  });
});

// An external thermostat drives a real device: it carries no setpoint feature
// of its own, and is identified by the THERMOSTAT_TARGET_FEATURE param instead.
describe('thermostat.createDevice - external', () => {
  const buildHandler = () => ({
    gladys: { device: { get: fake.resolves([]), create: fake((device) => Promise.resolve(device)) } },
    serviceId: 'service-id',
    invalidateDeviceCaches: fake.returns(null),
    createDevice,
  });

  const externalParams = [
    { name: 'THERMOSTAT_TYPE', value: 'external' },
    { name: 'THERMOSTAT_TARGET_FEATURE', value: 'netatmo-setpoint' },
  ];

  it('should carry the presets and the mode, and nothing else of its own', async () => {
    const handler = buildHandler();

    const created = await handler.createDevice({ name: 'Netatmo', params: externalParams });

    // The real device owns its setpoint and its running state. The preset and
    // the mode are Gladys's own: no thermostat publishes Gladys's presets, and
    // "stopped by Gladys" is a decision this service takes — a Netatmo does not
    // even expose a mode of its own.
    expect(featureTypes(created)).to.deep.equal(['preset', 'active-preset', 'mode']);
    expect(created.service_id).to.equal('service-id');
  });

  // Creating one would give the house two setpoints that drift apart.
  it('should drop a setpoint feature sent alongside an external device', async () => {
    const handler = buildHandler();

    const created = await handler.createDevice({
      name: 'Netatmo',
      features: [setpointFeature],
      params: externalParams,
    });

    expect(featureTypes(created)).to.deep.equal(['preset', 'active-preset', 'mode']);
  });

  // A pilot-wire thermostat is a heater regulating itself (C.1.1): driven by
  // its order, it owns its setpoint feature and drives no real one.
  const pilotWireHeater = (extra = [], type = 'pilot-wire') => ({
    name: 'Bureau',
    features: [
      {
        external_id: 'thermostat:bureau:target-temperature',
        category: 'thermostat',
        type: 'target-temperature',
      },
    ],
    params: [
      { name: 'THERMOSTAT_TYPE', value: type },
      { name: 'THERMOSTAT_PILOT_WIRE_FEATURE', value: 'heater-pilot-wire' },
      ...extra,
    ],
  });

  it('should save a heater regulating itself without a real setpoint to drive', async () => {
    const created = await buildHandler().createDevice(pilotWireHeater());

    expect(featureTypes(created)).to.include('target-temperature');
    expect(featureTypes(created)).to.include('operating-state');
  });

  it('should drop the real-thermostat params and the switch of a heater regulating itself', async () => {
    const created = await buildHandler().createDevice(
      pilotWireHeater([
        { name: 'THERMOSTAT_TARGET_FEATURE', value: 'netatmo-setpoint' },
        { name: 'THERMOSTAT_POWER_FEATURE', value: 'ac-power' },
        { name: 'THERMOSTAT_RELAY_FEATURE', value: 'stove-relay' },
        { name: 'THERMOSTAT_SWITCH_FEATURE', value: 'heater-switch' },
        { name: 'THERMOSTAT_MODE', value: 'cooling' },
      ]),
    );

    expect(created.params.find((param) => param.name === 'THERMOSTAT_TARGET_FEATURE').value).to.equal('');
    expect(created.params.find((param) => param.name === 'THERMOSTAT_POWER_FEATURE').value).to.equal('');
    expect(created.params.find((param) => param.name === 'THERMOSTAT_RELAY_FEATURE').value).to.equal('');
    expect(created.params.find((param) => param.name === 'THERMOSTAT_SWITCH_FEATURE').value).to.equal('');
    expect(created.params.find((param) => param.name === 'THERMOSTAT_MODE').value).to.equal('heating');
  });

  describe('heating relay', () => {
    const relayDevice = (type, sensor = 'panel-temp') => ({
      name: 'Stove',
      selector: 'stove',
      features: [setpointFeature],
      params: [
        { name: 'THERMOSTAT_TYPE', value: type },
        { name: 'THERMOSTAT_TARGET_FEATURE', value: 'panel-setpoint' },
        { name: 'THERMOSTAT_TEMPERATURE_FEATURE', value: sensor },
        { name: 'THERMOSTAT_RELAY_FEATURE', value: 'stove-relay' },
      ],
    });
    const relayHandler = () => {
      const handler = buildHandler();
      const relay = { selector: 'stove-relay', last_value: 1 };
      let saved = { id: 'stove-id', external_id: 'stove-external_id', ...relayDevice('external') };
      handler.gladys.device.create = fake(async (device) => {
        saved = device;
        return device;
      });
      handler.gladys.device.get = fake(async (query) => (query.service ? [saved] : [{ features: [relay] }]));
      Object.assign(handler, { releasedRelays: new Map(), runningPasses: new Set(), selfWrittenPowers: new Map() });
      handler.gladys.device.setValue = fake.resolves(null);
      return handler;
    };

    it('should keep the relay of a real thermostat, and leave it as it is', async () => {
      const handler = relayHandler();
      const real = relayDevice('external');
      real.params.push({ name: 'THERMOSTAT_CONTROL_TYPE', value: 'tpi' });
      const created = await handler.createDevice(real);
      expect(created.params.find((param) => param.name === 'THERMOSTAT_CONTROL_TYPE').value).to.equal('hysteresis');
      expect(created.params.find((param) => param.name === 'THERMOSTAT_RELAY_FEATURE').value).to.equal('stove-relay');
      assert.notCalled(handler.gladys.device.setValue);
    });

    it('should clear and open the relay of a thermostat turned virtual', async () => {
      const handler = relayHandler();
      const virtual = relayDevice('virtual');
      // A direct save may leave the same switch as the power.
      virtual.params.push({ name: 'THERMOSTAT_POWER_FEATURE', value: 'stove-relay' });
      const created = await handler.createDevice(virtual);
      expect(created.params.find((param) => param.name === 'THERMOSTAT_POWER_FEATURE').value).to.equal('');
      expect(created.params.find((param) => param.name === 'THERMOSTAT_RELAY_FEATURE').value).to.equal('');
      assert.calledOnceWithExactly(
        handler.gladys.device.setValue,
        sinon.match.any,
        sinon.match({ selector: 'stove-relay' }),
        0,
      );
    });

    // The core updates a device on its id or its external id alone.
    ['id', 'external_id'].forEach((key) => {
      it(`should open the relay of a thermostat saved without it on its ${key} only`, async () => {
        const handler = relayHandler();
        const update = relayDevice('virtual');
        delete update.selector;
        update[key] = `stove-${key}`;
        await handler.createDevice(update);
        assert.calledOnce(handler.gladys.device.setValue);
      });
    });

    it('should refuse a relay with no temperature sensor', async () => {
      const handler = relayHandler();
      let error = null;
      try {
        await handler.createDevice(relayDevice('external', ''));
      } catch (e) {
        error = e;
      }
      expect(error).to.be.instanceOf(BadParameters);
      assert.notCalled(handler.gladys.device.create);
    });
  });

  it('should save a real thermostat given a pilot wire as a pilot-wire thermostat', async () => {
    // How such a heater was saved before it had a type of its own.
    const created = await buildHandler().createDevice(pilotWireHeater([], 'external'));

    expect(created.params.find((param) => param.name === 'THERMOSTAT_TYPE').value).to.equal('pilot-wire');
    expect(featureTypes(created)).to.include('target-temperature');
  });

  it('should not check the range of a heater regulating itself, which takes none', async () => {
    // The form hides the range on such a heater: a stale inverted one must not
    // make it impossible to save.
    const created = await buildHandler().createDevice(
      pilotWireHeater([
        { name: 'THERMOSTAT_MIN_TEMP', value: '25' },
        { name: 'THERMOSTAT_MAX_TEMP', value: '8' },
      ]),
    );

    expect(featureTypes(created)).to.include('target-temperature');
  });

  it('should refuse a pilot-wire thermostat with no pilot wire', async () => {
    const handler = buildHandler();

    let error = null;
    try {
      await handler.createDevice({
        name: 'Bureau',
        features: [setpointFeature],
        params: [{ name: 'THERMOSTAT_TYPE', value: 'pilot-wire' }],
      });
    } catch (e) {
      error = e;
    }

    expect(error).to.be.an('error');
    assert.notCalled(handler.gladys.device.create);
  });

  it('should keep the external params', async () => {
    const handler = buildHandler();

    const created = await handler.createDevice({ name: 'Netatmo', params: externalParams });

    expect(created.params.map((param) => param.name)).to.have.members(['THERMOSTAT_TYPE', 'THERMOSTAT_TARGET_FEATURE']);
  });

  // Without a target there is nothing to drive: the device would sit in the
  // integration page doing nothing, with no way to tell why.
  it('should refuse an external thermostat with no target feature', async () => {
    const handler = buildHandler();

    let error = null;
    try {
      await handler.createDevice({ name: 'Netatmo', params: [{ name: 'THERMOSTAT_TYPE', value: 'external' }] });
    } catch (e) {
      error = e;
    }

    expect(error).to.be.an('error');
    assert.notCalled(handler.gladys.device.create);
  });

  it('should refuse an external thermostat whose target feature is empty', async () => {
    const handler = buildHandler();

    let error = null;
    try {
      await handler.createDevice({
        name: 'Netatmo',
        params: [
          { name: 'THERMOSTAT_TYPE', value: 'external' },
          { name: 'THERMOSTAT_TARGET_FEATURE', value: '' },
        ],
      });
    } catch (e) {
      error = e;
    }

    expect(error).to.be.an('error');
  });

  // A device saved with the virtual type still needs its own feature.
  it('should still require a feature when the type param says virtual', async () => {
    const handler = buildHandler();

    let error = null;
    try {
      await handler.createDevice({
        name: 'Salon',
        features: [],
        params: [{ name: 'THERMOSTAT_TYPE', value: 'virtual' }],
      });
    } catch (e) {
      error = e;
    }

    expect(error).to.be.an('error');
  });
});

describe('thermostat.postDelete', () => {
  const buildHandler = () => ({
    invalidateDeviceCaches: fake.returns(null),
    broadcastConfigUpdated: fake.returns(null),
    postDelete,
  });

  it('should drop the caches derived from the device list', async () => {
    // The features, the params and the schedule link all go with the device row,
    // so there is no state left to clean up: only the caches, or the next pass
    // would still regulate a thermostat that no longer exists.
    const handler = buildHandler();

    await handler.postDelete({ features: [{ selector: 'thermostat-living-room' }] });

    assert.calledOnce(handler.invalidateDeviceCaches);
  });

  it('should tell the open dashboards to reload, so a widget on the deleted thermostat says so', async () => {
    const handler = buildHandler();

    await handler.postDelete({ features: [{ selector: 'thermostat-living-room' }] });

    assert.calledOnce(handler.broadcastConfigUpdated);
  });

  it('should open the heating relay the deleted thermostat drove', async () => {
    const handler = buildHandler();
    const relay = { selector: 'stove-relay', last_value: 1 };
    Object.assign(handler, { releasedRelays: new Map(), runningPasses: new Set(), selfWrittenPowers: new Map() });
    handler.gladys = {
      device: {
        get: fake(async (query) => (query.service ? [] : [{ features: [relay] }])),
        setValue: fake.resolves(null),
      },
    };

    await handler.postDelete({
      id: 'stove-id',
      selector: 'stove',
      params: [
        { name: 'THERMOSTAT_TYPE', value: 'external' },
        { name: 'THERMOSTAT_RELAY_FEATURE', value: 'stove-relay' },
      ],
    });

    assert.calledOnceWithExactly(handler.gladys.device.setValue, { features: [relay] }, relay, 0);
  });

  it('should not need the deleted device to carry anything', async () => {
    const handler = buildHandler();

    await handler.postDelete({});

    assert.calledOnce(handler.invalidateDeviceCaches);
  });
});

describe('thermostat.createDevice - defensive paths', () => {
  it('should refuse a device with no features field at all', async () => {
    const handler = {
      gladys: { device: { create: fake.resolves(null) } },
      serviceId: 'service-id',
      invalidateDeviceCaches: fake.returns(null),
      createDevice,
    };

    let error = null;
    try {
      await handler.createDevice({ name: 'Salon' });
    } catch (e) {
      error = e;
    }

    expect(error).to.not.equal(null);
    assert.notCalled(handler.gladys.device.create);
  });
});

const { expect } = require('chai');
const sinon = require('sinon').createSandbox();
const proxyquire = require('proxyquire').noCallThru();

const { fake, assert } = sinon;

const {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  PILOT_WIRE_MODE,
  THERMOSTAT_MODE,
  THERMOSTAT_OPERATING_STATE,
} = require('../../../../utils/constants');
const ThermostatHandler = require('../../../../services/thermostat/lib');

// The opening times, the pending delay checks and the windows seen open the handler keeps (A.1).
const windowState = () => ({
  windowOpenedAt: new Map(),
  windowTimers: new Map(),
  openWindows: new Set(),
  triggerApplySchedules: fake(),
});
const handlerOf = (gladys) => ({ gladys, ...windowState() });

const loadModule = () =>
  proxyquire('../../../../services/thermostat/lib/thermostat.onWindowOpen', {
    '../../../utils/logger': {
      debug: fake.returns(null),
      info: fake.returns(null),
      warn: fake.returns(null),
    },
  });

const buildGladys = ({ switchOn = true, windowParam = 'window-sensor' } = {}) => {
  const switchDevice = {
    features: [{ selector: 'heater-switch', last_value: switchOn ? 1 : 0 }],
  };
  const thermostatDevice = {
    features: [
      {
        selector: 'thermostat-living-room',
        category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
        type: DEVICE_FEATURE_TYPES.THERMOSTAT.TARGET_TEMPERATURE,
      },
    ],
    params: [
      { name: 'THERMOSTAT_WINDOW_FEATURE', value: windowParam },
      { name: 'THERMOSTAT_WINDOW_DELAY', value: '0' },
      { name: 'THERMOSTAT_SWITCH_FEATURE', value: 'heater-switch' },
    ],
  };
  const setValue = fake.resolves(null);
  return {
    gladys: {
      device: {
        get: fake((query) => {
          if (query && query.service === 'thermostat') {
            return Promise.resolve([thermostatDevice]);
          }
          if (query && query.device_feature_selectors === 'heater-switch') {
            return Promise.resolve([switchDevice]);
          }
          return Promise.resolve([]);
        }),
        setValue,
      },
      stateManager: {
        get: fake((type, externalId) => {
          if (type === 'deviceFeatureByExternalId' && externalId === 'zigbee2mqtt:window:contact') {
            return { selector: 'window-sensor' };
          }
          return null;
        }),
      },
    },
    setValue,
  };
};

describe('thermostat.onDeviceNewState (window open)', () => {
  beforeEach(() => {
    sinon.reset();
  });

  it('should cut the switch on the service event shape { device_feature_external_id, state }', async () => {
    const mod = loadModule();
    const { gladys, setValue } = buildGladys({ switchOn: true });
    await mod.onDeviceNewState.call(handlerOf(gladys), {
      device_feature_external_id: 'zigbee2mqtt:window:contact',
      state: 0,
    });
    expect(setValue.calledOnce).to.equal(true);
    expect(setValue.firstCall.args[2]).to.equal(0);
  });

  it('should cut the switch on the legacy event shape { device_feature, last_value }', async () => {
    const mod = loadModule();
    const { gladys, setValue } = buildGladys({ switchOn: true });
    await mod.onDeviceNewState.call(handlerOf(gladys), {
      device_feature: 'window-sensor',
      last_value: 0,
    });
    expect(setValue.calledOnce).to.equal(true);
    expect(setValue.firstCall.args[2]).to.equal(0);
  });

  it('should do nothing when the window closes (state 1)', async () => {
    const mod = loadModule();
    const { gladys, setValue } = buildGladys({ switchOn: true });
    await mod.onDeviceNewState.call(handlerOf(gladys), {
      device_feature_external_id: 'zigbee2mqtt:window:contact',
      state: 1,
    });
    expect(setValue.called).to.equal(false);
  });

  it('should do nothing when the changed feature is not a configured window sensor', async () => {
    const mod = loadModule();
    const { gladys, setValue } = buildGladys({ switchOn: true });
    await mod.onDeviceNewState.call(handlerOf(gladys), {
      device_feature: 'some-other-sensor',
      last_value: 0,
    });
    expect(setValue.called).to.equal(false);
  });

  it('should not send a command when the switch is already OFF', async () => {
    const mod = loadModule();
    const { gladys, setValue } = buildGladys({ switchOn: false });
    await mod.onDeviceNewState.call(handlerOf(gladys), {
      device_feature_external_id: 'zigbee2mqtt:window:contact',
      state: 0,
    });
    expect(setValue.called).to.equal(false);
  });
});

// The immediate cut has to reach an external thermostat too: it carries no
// setpoint feature and no switch, so a listener that requires either skips it
// and leaves the heating running until the next minute tick.
describe('thermostat.onDeviceNewState (window open, external thermostat)', () => {
  afterEach(() => {
    sinon.restore();
  });

  const buildExternalGladys = ({ modeValue = 1 } = {}) => {
    const externalThermostat = {
      selector: 'netatmo-thermostat',
      // No feature of its own beyond the preset: the real device owns the rest.
      features: [],
      params: [
        { name: 'THERMOSTAT_TYPE', value: 'external' },
        { name: 'THERMOSTAT_TARGET_FEATURE', value: 'netatmo-setpoint' },
        { name: 'THERMOSTAT_MODE_FEATURE', value: 'netatmo-mode' },
        { name: 'THERMOSTAT_WINDOW_FEATURE', value: 'window-sensor' },
        { name: 'THERMOSTAT_WINDOW_DELAY', value: '0' },
      ],
    };
    const setValue = fake.resolves(null);
    return {
      gladys: {
        device: {
          get: fake((query) => {
            if (query && query.service === 'thermostat') {
              return Promise.resolve([externalThermostat]);
            }
            if (query && query.device_feature_selectors === 'netatmo-setpoint') {
              return Promise.resolve([
                { selector: 'netatmo-device', features: [{ selector: 'netatmo-setpoint', last_value: 21 }] },
              ]);
            }
            if (query && query.device_feature_selectors === 'netatmo-mode') {
              return Promise.resolve([
                { selector: 'netatmo-device', features: [{ selector: 'netatmo-mode', last_value: modeValue }] },
              ]);
            }
            return Promise.resolve([]);
          }),
          setValue,
        },
        stateManager: { get: fake.returns(null) },
      },
      setValue,
      selfWrittenSetpoints: new Map(),
      observedSetpoints: new Map(),
      replacedSetpoints: new Map(),
      openWindows: new Set(),
    };
  };

  it('should stop an external thermostat instead of looking for a switch', async () => {
    const mod = loadModule();
    const handler = {
      ...buildExternalGladys(),
      ...windowState(),
      windowSelectorsCache: null,
      targetSelectorsCache: new Set(),
    };

    await mod.onDeviceNewState.call(handler, { device_feature: 'window-sensor', last_value: 0 });

    const written = handler.gladys.device.setValue.getCalls().map((call) => [call.args[1].selector, call.args[2]]);
    // The mode goes first — it is the actual stop — then the frost setpoint as
    // the fallback for a device with no mode feature.
    expect(written).to.deep.equal([
      ['netatmo-mode', 0],
      ['netatmo-setpoint', 7],
    ]);
  });

  it('should mark the frost setpoint it writes, so the report is not held', async () => {
    const mod = loadModule();
    const handler = {
      ...buildExternalGladys(),
      ...windowState(),
      windowSelectorsCache: null,
      targetSelectorsCache: new Set(),
    };

    await mod.onDeviceNewState.call(handler, { device_feature: 'window-sensor', last_value: 0 });

    expect(handler.selfWrittenSetpoints.get('netatmo-setpoint')).to.equal(7);
  });

  it('should swallow a failure to stop the device', async () => {
    // stopExternalThermostat swallows its own write errors, so the guard here is
    // for the unexpected — a lookup that throws, a device row that vanished.
    // One unreachable thermostat must not stop the listener for the others.
    const mod = proxyquire('../../../../services/thermostat/lib/thermostat.onWindowOpen', {
      './thermostat.applySchedules': {
        getThermostatFeature: () => null,
        stopExternalThermostat: () => Promise.reject(new Error('offline')),
      },
      '../../../utils/logger': {
        debug: fake.returns(null),
        info: fake.returns(null),
        warn: fake.returns(null),
      },
    });
    const handler = {
      ...buildExternalGladys(),
      ...windowState(),
      windowSelectorsCache: null,
      targetSelectorsCache: new Set(),
    };
    // The lookup itself fails, which stopExternalThermostat does not guard: one
    // unreachable thermostat must not stop the listener for the others.
    handler.gladys.device.get = fake((query) => {
      if (query && query.service === 'thermostat') {
        return Promise.resolve([
          {
            selector: 'netatmo-thermostat',
            features: [],
            params: [
              { name: 'THERMOSTAT_TYPE', value: 'external' },
              { name: 'THERMOSTAT_TARGET_FEATURE', value: 'netatmo-setpoint' },
              { name: 'THERMOSTAT_WINDOW_FEATURE', value: 'window-sensor' },
              { name: 'THERMOSTAT_WINDOW_DELAY', value: '0' },
            ],
          },
        ]);
      }
      return Promise.reject(new Error('offline'));
    });

    await mod.onDeviceNewState.call(handler, { device_feature: 'window-sensor', last_value: 0 });
  });
});

describe('thermostat.onDeviceNewState (window open, pilot-wire heater)', () => {
  afterEach(() => {
    sinon.restore();
  });

  const buildPilotWireHandler = ({ mode = null } = {}) => {
    const operatingState = {
      selector: 'living-room:operating-state',
      category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
      type: DEVICE_FEATURE_TYPES.THERMOSTAT.OPERATING_STATE,
      last_value: 1,
    };
    const thermostat = {
      selector: 'living-room',
      features: [
        operatingState,
        ...(mode === null
          ? []
          : [
              {
                selector: 'living-room:mode',
                category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
                type: DEVICE_FEATURE_TYPES.THERMOSTAT.MODE,
                last_value: mode,
              },
            ]),
      ],
      params: [
        { name: 'THERMOSTAT_PILOT_WIRE_FEATURE', value: 'heater-pilot-wire' },
        { name: 'THERMOSTAT_WINDOW_FEATURE', value: 'window-sensor' },
        { name: 'THERMOSTAT_WINDOW_DELAY', value: '0' },
      ],
    };
    return {
      ...windowState(),
      operatingState,
      gladys: {
        device: {
          get: fake((query) => {
            if (query && query.service === 'thermostat') {
              return Promise.resolve([thermostat]);
            }
            if (query && query.device_feature_selectors === 'heater-pilot-wire') {
              return Promise.resolve([
                {
                  selector: 'heater',
                  features: [{ selector: 'heater-pilot-wire', last_value: PILOT_WIRE_MODE.COMFORT }],
                },
              ]);
            }
            return Promise.resolve([]);
          }),
          setValue: fake.resolves(null),
          saveState: fake.resolves(null),
        },
        stateManager: { get: fake.returns(null) },
      },
      windowSelectorsCache: null,
      targetSelectorsCache: new Set(),
      selfWrittenSetpoints: new Map(),
      observedSetpoints: new Map(),
      replacedSetpoints: new Map(),
      openWindows: new Set(),
    };
  };

  // Frost protection rather than off: off also turns the heater's own frost
  // guard off, for a window left open on a winter night.
  it('should send frost protection at once, with no switch to look for', async () => {
    const mod = loadModule();
    const handler = buildPilotWireHandler();

    await mod.onDeviceNewState.call(handler, { device_feature: 'window-sensor', last_value: 0 });

    const [, feature, value] = handler.gladys.device.setValue.firstCall.args;
    expect(feature.selector).to.equal('heater-pilot-wire');
    expect(value).to.equal(PILOT_WIRE_MODE.FROST_PROTECTION);
    assert.calledWith(handler.gladys.device.saveState, handler.operatingState, THERMOSTAT_OPERATING_STATE.IDLE);
    // Marked as its own: the module's report of it is no press of its button.
    expect(handler.selfWrittenSetpoints.get('heater-pilot-wire')).to.equal(PILOT_WIRE_MODE.FROST_PROTECTION);
  });

  // Stopped, the heater carries off: frost protection would only raise it,
  // then the closing drop it back to off.
  it('should send off to a stopped heater', async () => {
    const mod = loadModule();
    const handler = buildPilotWireHandler({ mode: THERMOSTAT_MODE.OFF });

    await mod.onDeviceNewState.call(handler, { device_feature: 'window-sensor', last_value: 0 });

    const [, feature, value] = handler.gladys.device.setValue.firstCall.args;
    expect(feature.selector).to.equal('heater-pilot-wire');
    expect(value).to.equal(PILOT_WIRE_MODE.OFF);
  });
});

// Waiting for the next tick left the heating off for up to a minute once the
// window was closed, and a pilot-wire card said its order was on its way.
describe('thermostat.onDeviceNewState (window closed)', () => {
  afterEach(() => {
    sinon.restore();
  });

  const buildHandler = () => ({
    ...buildGladys({ switchOn: false }),
    ...windowState(),
    windowSelectorsCache: null,
    targetSelectorsCache: null,
  });

  it('should run a pass at once when a window seen open closes', async () => {
    const mod = loadModule();
    const handler = buildHandler();

    await mod.onDeviceNewState.call(handler, { device_feature: 'window-sensor', last_value: 0 });
    assert.notCalled(handler.triggerApplySchedules);
    await mod.onDeviceNewState.call(handler, { device_feature: 'window-sensor', last_value: 1 });

    assert.calledOnce(handler.triggerApplySchedules);
    expect(handler.openWindows.has('window-sensor')).to.equal(false);
  });

  // A contact re-reports its state: a window closed for hours must not run a
  // pass on every report.
  it('should not run a pass for a window that stays closed', async () => {
    const mod = loadModule();
    const handler = buildHandler();

    await mod.onDeviceNewState.call(handler, { device_feature: 'window-sensor', last_value: 0 });
    await mod.onDeviceNewState.call(handler, { device_feature: 'window-sensor', last_value: 1 });
    await mod.onDeviceNewState.call(handler, { device_feature: 'window-sensor', last_value: 1 });

    assert.calledOnce(handler.triggerApplySchedules);
  });

  it('should not run a pass for a sensor that is no configured window', async () => {
    const mod = loadModule();
    const handler = buildHandler();
    handler.openWindows.add('some-other-sensor');

    await mod.onDeviceNewState.call(handler, { device_feature: 'some-other-sensor', last_value: 1 });

    assert.notCalled(handler.triggerApplySchedules);
  });

  it('should ignore a report with no value', async () => {
    const mod = loadModule();
    const handler = buildHandler();

    await mod.onDeviceNewState.call(handler, { device_feature: 'window-sensor', last_value: null });

    assert.notCalled(handler.gladys.device.get);
  });
});

describe('thermostat.onDeviceNewState - ignored events', () => {
  beforeEach(() => {
    sinon.reset();
  });

  it('should ignore a missing event', async () => {
    const mod = loadModule();
    const { gladys, setValue } = buildGladys();

    await mod.onDeviceNewState.call(handlerOf(gladys), null);

    expect(setValue.called).to.equal(false);
    expect(gladys.device.get.called).to.equal(false);
  });

  // A non-zero value is not a window opening, but it can be a setpoint changed
  // on a real thermostat, so the selectors are consulted. They are cached and
  // built by the same pass as the window ones, so this costs a single query for
  // the whole house — and nothing at all once the cache is warm.
  it('should not act on a non-zero value that is not a driven setpoint', async () => {
    const mod = loadModule();
    const { gladys, setValue } = buildGladys();
    const handler = { ...handlerOf(gladys), windowSelectorsCache: null, targetSelectorsCache: null };

    await mod.onDeviceNewState.call(handler, { device_feature: 'window-sensor', last_value: 1 });
    await mod.onDeviceNewState.call(handler, { device_feature: 'window-sensor', last_value: 1 });

    expect(setValue.called).to.equal(false);
    expect(gladys.device.get.callCount).to.equal(1);
  });

  it('should ignore an event whose feature cannot be resolved', async () => {
    const mod = loadModule();
    const { gladys } = buildGladys();

    await mod.onDeviceNewState.call(handlerOf(gladys), { device_feature_external_id: 'unknown:device', state: 0 });

    expect(gladys.device.get.called).to.equal(false);
  });

  it('should ignore an event carrying no selector at all', async () => {
    const mod = loadModule();
    const { gladys } = buildGladys();

    await mod.onDeviceNewState.call(handlerOf(gladys), { state: 0 });

    expect(gladys.device.get.called).to.equal(false);
  });

  it('should accept the device_feature_selector shape', async () => {
    const mod = loadModule();
    const { gladys, setValue } = buildGladys({ switchOn: true });

    await mod.onDeviceNewState.call(handlerOf(gladys), { device_feature_selector: 'window-sensor', state: 0 });

    expect(setValue.calledOnce).to.equal(true);
  });

  it('should do nothing when there is no thermostat device', async () => {
    const mod = loadModule();
    const setValue = fake.resolves(null);
    const gladys = {
      device: { get: fake.resolves([]), setValue },
      stateManager: { get: fake.returns({ selector: 'window-sensor' }) },
    };

    await mod.onDeviceNewState.call(handlerOf(gladys), { device_feature: 'window-sensor', last_value: 0 });

    expect(setValue.called).to.equal(false);
  });

  it('should tolerate device.get returning nothing', async () => {
    const mod = loadModule();
    const setValue = fake.resolves(null);
    const gladys = {
      device: { get: fake.resolves(null), setValue },
      stateManager: { get: fake.returns({ selector: 'window-sensor' }) },
    };

    await mod.onDeviceNewState.call(handlerOf(gladys), { device_feature: 'window-sensor', last_value: 0 });

    expect(setValue.called).to.equal(false);
  });

  it('should skip a thermostat device without a setpoint feature', async () => {
    const mod = loadModule();
    const setValue = fake.resolves(null);
    const gladys = {
      device: {
        get: fake.resolves([{ features: [{ selector: 'x', category: 'light', type: 'binary' }], params: [] }]),
        setValue,
      },
      stateManager: { get: fake.returns({ selector: 'window-sensor' }) },
    };

    await mod.onDeviceNewState.call(handlerOf(gladys), { device_feature: 'window-sensor', last_value: 0 });

    expect(setValue.called).to.equal(false);
  });

  it('should skip a thermostat whose window sensor is a different feature', async () => {
    const mod = loadModule();
    const { gladys, setValue } = buildGladys({ switchOn: true });

    await mod.onDeviceNewState.call(handlerOf(gladys), { device_feature: 'another-window', last_value: 0 });

    expect(setValue.called).to.equal(false);
  });

  it('should skip a thermostat without params', async () => {
    const mod = loadModule();
    const setValue = fake.resolves(null);
    const gladys = {
      device: {
        get: fake.resolves([
          {
            features: [
              {
                selector: 'thermostat-living-room',
                category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
                type: DEVICE_FEATURE_TYPES.THERMOSTAT.TARGET_TEMPERATURE,
              },
            ],
            params: [],
          },
        ]),
        setValue,
      },
      stateManager: { get: fake.returns({ selector: 'window-sensor' }) },
    };

    await mod.onDeviceNewState.call(handlerOf(gladys), { device_feature: 'window-sensor', last_value: 0 });

    expect(setValue.called).to.equal(false);
  });

  it('should not re-cut a switch that is already off', async () => {
    const mod = loadModule();
    const { gladys, setValue } = buildGladys({ switchOn: false });

    await mod.onDeviceNewState.call(handlerOf(gladys), { device_feature: 'window-sensor', last_value: 0 });

    expect(setValue.called).to.equal(false);
  });

  it('should swallow a failure while turning the switch off', async () => {
    const mod = loadModule();
    const { gladys } = buildGladys({ switchOn: true });
    gladys.device.setValue = fake.rejects(new Error('switch offline'));

    await mod.onDeviceNewState.call(handlerOf(gladys), { device_feature: 'window-sensor', last_value: 0 });

    expect(gladys.device.setValue.calledOnce).to.equal(true);
  });

  it('should swallow a failure while loading the thermostats', async () => {
    const mod = loadModule();
    const setValue = fake.resolves(null);
    const gladys = {
      device: { get: fake.rejects(new Error('db down')), setValue },
      stateManager: { get: fake.returns({ selector: 'window-sensor' }) },
    };

    await mod.onDeviceNewState.call(handlerOf(gladys), { device_feature: 'window-sensor', last_value: 0 });

    expect(setValue.called).to.equal(false);
  });
});

describe('thermostat.onDeviceNewState - window selector cache', () => {
  beforeEach(() => {
    sinon.reset();
  });

  it('should reject a non-window selector without loading the thermostat devices twice', async () => {
    const mod = loadModule();
    const { gladys, setValue } = buildGladys();
    const handler = { ...handlerOf(gladys), windowSelectorsCache: null };

    // First event builds the cache, the next ones must hit it instead of querying again.
    await mod.onDeviceNewState.call(handler, { device_feature: 'some-other-sensor', last_value: 0 });
    await mod.onDeviceNewState.call(handler, { device_feature: 'yet-another-sensor', last_value: 0 });
    await mod.onDeviceNewState.call(handler, { device_feature: 'a-third-sensor', last_value: 0 });

    expect(gladys.device.get.callCount).to.equal(1);
    expect(setValue.called).to.equal(false);
  });

  it('should still cut the switch for a cached window selector', async () => {
    const mod = loadModule();
    const { gladys, setValue } = buildGladys({ switchOn: true });
    const handler = { ...handlerOf(gladys), windowSelectorsCache: null };

    await mod.onDeviceNewState.call(handler, { device_feature: 'some-other-sensor', last_value: 0 });
    await mod.onDeviceNewState.call(handler, { device_feature: 'window-sensor', last_value: 0 });

    expect(setValue.calledOnce).to.equal(true);
  });

  it('should rebuild the cache once it has been invalidated', async () => {
    const mod = loadModule();
    const { gladys } = buildGladys();
    const handler = {
      ...handlerOf(gladys),
      windowSelectorsCache: null,
      targetSelectorsCache: new Set(['netatmo-setpoint']),
      invalidateDeviceCaches: mod.invalidateDeviceCaches,
    };

    await mod.onDeviceNewState.call(handler, { device_feature: 'some-other-sensor', last_value: 0 });
    expect(gladys.device.get.callCount).to.equal(1);

    handler.invalidateDeviceCaches();
    expect(handler.windowSelectorsCache).to.equal(null);
    // The same invalidation covers the driven setpoints: both are derived from
    // this service's devices and go stale at the same moments.
    expect(handler.targetSelectorsCache).to.equal(null);

    await mod.onDeviceNewState.call(handler, { device_feature: 'some-other-sensor', last_value: 0 });
    expect(gladys.device.get.callCount).to.equal(2);
  });

  it('should drop the cache when a thermostat is updated', async () => {
    // A device saved through the generic device route can carry a new window
    // sensor: without postUpdate the immediate cut-off would keep watching the
    // previous one until the next create, delete or restart.
    const mod = loadModule();
    const { gladys } = buildGladys();
    const handler = {
      ...handlerOf(gladys),
      windowSelectorsCache: null,
      invalidateDeviceCaches: mod.invalidateDeviceCaches,
      primeObservedSetpoints: fake.resolves(null),
      postUpdate: mod.postUpdate,
    };

    await mod.onDeviceNewState.call(handler, { device_feature: 'some-other-sensor', last_value: 0 });
    expect(handler.windowSelectorsCache).to.not.equal(null);

    await handler.postUpdate();

    expect(handler.windowSelectorsCache).to.equal(null);
    // A re-pointed target gets its setpoint reference, as at service start.
    assert.calledOnce(handler.primeObservedSetpoints);
  });

  it('should seed the setpoint references of a thermostat just created', () => {
    // The core calls postCreate on a creation: the new target had no reference,
    // and the first turn of the appliance's own dial was only taken as one.

    expect(ThermostatHandler.prototype.postCreate).to.equal(ThermostatHandler.prototype.postUpdate);
  });

  it('should expose the configured window selectors', async () => {
    const mod = loadModule();
    const { gladys } = buildGladys();

    const selectors = await mod.getWindowSelectors.call({ gladys, windowSelectorsCache: null });

    expect([...selectors]).to.deep.equal(['window-sensor']);
  });

  it('should expose every window of a thermostat watching several', async () => {
    const mod = loadModule();
    const { gladys } = buildGladys({ windowParam: '["salon-window","kitchen-door"]' });

    const selectors = await mod.getWindowSelectors.call({ gladys, windowSelectorsCache: null });

    expect([...selectors]).to.deep.equal(['salon-window', 'kitchen-door']);
  });

  // Any of the openings of an open-plan floor stops its heating (A.1.1).
  it('should cut the switch when any of several windows opens', async () => {
    const mod = loadModule();
    const { gladys, setValue } = buildGladys({ windowParam: '["salon-window","kitchen-door"]' });

    await mod.onDeviceNewState.call(handlerOf(gladys), { device_feature: 'kitchen-door', last_value: 0 });

    assert.calledOnce(setValue);
    expect(setValue.firstCall.args[2]).to.equal(0);
  });

  it('should return an empty set when no thermostat configures a window', async () => {
    const mod = loadModule();
    const gladys = { device: { get: fake.resolves([{ params: [] }, {}]) } };

    const selectors = await mod.getWindowSelectors.call({ gladys, windowSelectorsCache: null });

    expect(selectors.size).to.equal(0);
  });
});

describe('thermostat.onDeviceNewState - per-device rejection after the cache hit', () => {
  beforeEach(() => {
    sinon.reset();
  });

  // The cache says "this selector is a window somewhere", but each thermostat is
  // still checked individually: a house can have several, only one of which is
  // wired to the sensor that changed.
  const buildTwoThermostats = (second) => {
    const setValue = fake.resolves(null);
    const configured = {
      features: [
        {
          selector: 'thermostat-living-room',
          category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
          type: DEVICE_FEATURE_TYPES.THERMOSTAT.TARGET_TEMPERATURE,
        },
      ],
      params: [
        { name: 'THERMOSTAT_WINDOW_FEATURE', value: 'window-sensor' },
        { name: 'THERMOSTAT_WINDOW_DELAY', value: '0' },
        { name: 'THERMOSTAT_SWITCH_FEATURE', value: 'heater-switch' },
      ],
    };
    return {
      setValue,
      gladys: {
        device: {
          get: fake((query) => {
            if (query && query.service === 'thermostat') {
              return Promise.resolve([second, configured]);
            }
            if (query && query.device_feature_selectors === 'heater-switch') {
              return Promise.resolve([{ features: [{ selector: 'heater-switch', last_value: 1 }] }]);
            }
            return Promise.resolve([]);
          }),
          setValue,
        },
        stateManager: { get: fake.returns(null) },
      },
    };
  };

  it('should skip a thermostat without a setpoint feature', async () => {
    const mod = loadModule();
    const { gladys, setValue } = buildTwoThermostats({ features: [], params: [] });

    await mod.onDeviceNewState.call(handlerOf(gladys), { device_feature: 'window-sensor', last_value: 0 });

    // The other thermostat is still regulated
    expect(setValue.calledOnce).to.equal(true);
  });

  it('should skip a thermostat watching another window', async () => {
    const mod = loadModule();
    const { gladys, setValue } = buildTwoThermostats({
      features: [
        {
          selector: 'thermostat-bedroom',
          category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
          type: DEVICE_FEATURE_TYPES.THERMOSTAT.TARGET_TEMPERATURE,
        },
      ],
      params: [
        { name: 'THERMOSTAT_WINDOW_FEATURE', value: 'another-window' },
        { name: 'THERMOSTAT_WINDOW_DELAY', value: '0' },
        { name: 'THERMOSTAT_SWITCH_FEATURE', value: 'bedroom-switch' },
      ],
    });

    await mod.onDeviceNewState.call(handlerOf(gladys), { device_feature: 'window-sensor', last_value: 0 });

    expect(setValue.calledOnce).to.equal(true);
    expect(setValue.firstCall.args[1].selector).to.equal('heater-switch');
  });

  it('should skip a thermostat whose window has no switch wired', async () => {
    const mod = loadModule();
    const { gladys, setValue } = buildTwoThermostats({
      features: [
        {
          selector: 'thermostat-bedroom',
          category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
          type: DEVICE_FEATURE_TYPES.THERMOSTAT.TARGET_TEMPERATURE,
        },
      ],
      params: [
        { name: 'THERMOSTAT_WINDOW_FEATURE', value: 'window-sensor' },
        { name: 'THERMOSTAT_WINDOW_DELAY', value: '0' },
      ],
    });

    await mod.onDeviceNewState.call(handlerOf(gladys), { device_feature: 'window-sensor', last_value: 0 });

    expect(setValue.calledOnce).to.equal(true);
  });

  it('should skip a thermostat that lost its params between the two reads', async () => {
    const mod = loadModule();
    const setValue = fake.resolves(null);
    let call = 0;
    const gladys = {
      device: {
        get: fake((query) => {
          if (query && query.service === 'thermostat') {
            call += 1;
            // The cache is built from a configured device; by the time the second
            // read happens its params are gone, so buildParamsConfig returns null.
            return Promise.resolve(
              call === 1
                ? [
                    {
                      params: [
                        { name: 'THERMOSTAT_WINDOW_FEATURE', value: 'window-sensor' },
                        { name: 'THERMOSTAT_WINDOW_DELAY', value: '0' },
                      ],
                    },
                  ]
                : [
                    {
                      features: [
                        {
                          selector: 'thermostat-living-room',
                          category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
                          type: DEVICE_FEATURE_TYPES.THERMOSTAT.TARGET_TEMPERATURE,
                        },
                      ],
                      params: [],
                    },
                  ],
            );
          }
          return Promise.resolve([]);
        }),
        setValue,
      },
      stateManager: { get: fake.returns(null) },
    };

    await mod.onDeviceNewState.call(handlerOf(gladys), { device_feature: 'window-sensor', last_value: 0 });

    expect(setValue.called).to.equal(false);
  });

  it('should stop when the thermostat devices disappear between the two reads', async () => {
    const mod = loadModule();
    const setValue = fake.resolves(null);
    let call = 0;
    const gladys = {
      device: {
        get: fake(() => {
          call += 1;
          // First read builds the cache, the device is deleted right after.
          return Promise.resolve(
            call === 1
              ? [
                  {
                    params: [
                      { name: 'THERMOSTAT_WINDOW_FEATURE', value: 'window-sensor' },
                      { name: 'THERMOSTAT_WINDOW_DELAY', value: '0' },
                    ],
                  },
                ]
              : [],
          );
        }),
        setValue,
      },
      stateManager: { get: fake.returns(null) },
    };

    await mod.onDeviceNewState.call(handlerOf(gladys), { device_feature: 'window-sensor', last_value: 0 });

    expect(setValue.called).to.equal(false);
  });
});

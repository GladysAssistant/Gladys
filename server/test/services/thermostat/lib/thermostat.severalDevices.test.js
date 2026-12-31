const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { fake, assert } = sinon;

const db = require('../../../../models');
const {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
  EVENTS,
  PILOT_WIRE_MODE,
  THERMOSTAT_MODE,
  THERMOSTAT_OPERATING_STATE,
  THERMOSTAT_PRESET,
} = require('../../../../utils/constants');
const ThermostatHandler = require('../../../../services/thermostat/lib');
const { getCurrentDayAndMinutes } = require('../../../../utils/thermostatSchedule');

const { THERMOSTAT } = DEVICE_FEATURE_TYPES;
const DEVICES_OFF = 'THERMOSTAT_DEVICES_OFF';

// One thermostat driving several devices (docs/specs/thermostat.md A.0.5), with
// the whole service running on a house kept in memory: only the schedule and the
// marks the service clears in the database are stubbed.
describe('thermostat driving several devices', () => {
  let house;
  let thermostat;
  let schedule;
  let handler;
  let failing;

  const own = (type, lastValue) => ({
    selector: `room:${type}`,
    category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
    type,
    last_value: lastValue,
  });

  const getParam = (name) => {
    const param = thermostat.params.find((candidate) => candidate.name === name);
    return param ? param.value : undefined;
  };
  const setParam = (name, value) => {
    thermostat.params = [...thermostat.params.filter((param) => param.name !== name), { name, value }];
  };
  const valueOf = (selector) => house[selector].last_value;
  const ownValue = (type) => thermostat.features.find((feature) => feature.type === type).last_value;

  const build = ({ params, features, preset = THERMOSTAT_PRESET.COMFORT, state = THERMOSTAT_OPERATING_STATE.IDLE }) => {
    house = {};
    Object.entries(features).forEach(([selector, feature]) => {
      house[selector] = { selector, ...feature };
    });
    thermostat = {
      id: 'a810b8db-6d04-4697-bed3-c4b72c996279',
      selector: 'room',
      features: [
        own(THERMOSTAT.PRESET, preset),
        own(THERMOSTAT.MODE, THERMOSTAT_MODE.HEATING),
        ...(params.THERMOSTAT_TYPE === 'external'
          ? []
          : [own(THERMOSTAT.TARGET_TEMPERATURE, 21), own(THERMOSTAT.OPERATING_STATE, state)]),
      ],
      params: Object.entries({
        THERMOSTAT_PRESET_COMFORT: '21',
        THERMOSTAT_WINDOW_DELAY: '0',
        ...params,
      }).map(([name, value]) => ({ name, value })),
    };
    handler = new ThermostatHandler(
      {
        device: {
          get: fake(async (query) => {
            if (query.service === 'thermostat') {
              return [
                // One saved with no param drives nothing.
                { id: 'bare', selector: 'bare', features: [], params: [] },
                { ...thermostat, features: thermostat.features.map((feature) => ({ ...feature })) },
              ];
            }
            const feature = house[query.device_feature_selectors];
            return feature ? [{ selector: 'owner', features: [{ ...feature }] }] : [];
          }),
          setValue: fake(async (device, feature, value) => {
            if (failing.includes(feature.selector)) {
              throw new Error('unreachable');
            }
            house[feature.selector].last_value = value;
          }),
          saveState: fake(async (feature, value) => {
            thermostat.features = thermostat.features.map((candidate) =>
              candidate.selector === feature.selector ? { ...candidate, last_value: value } : candidate,
            );
          }),
          setParam: fake(async (device, name, value) => setParam(name, value)),
        },
        variable: { getValue: fake.resolves('UTC') },
        event: { emit: fake.returns(null) },
      },
      'service-id',
    );
    handler.triggerApplySchedules = fake.returns(null);
  };

  // A device reporting a change made on it, as its integration does.
  const report = async (selector, value) => {
    house[selector].last_value = value;
    await handler.onDeviceNewState({ device_feature: selector, last_value: value });
  };
  const broadcasts = () =>
    handler.gladys.event.emit.getCalls().filter((call) => call.args[0] === EVENTS.WEBSOCKET.SEND_ALL).length;

  beforeEach(() => {
    failing = [];
    schedule = null;
    sinon.stub(db.ThermostatScheduleDevice, 'findOne').callsFake(async () => (schedule ? { schedule } : null));
    sinon.stub(db.ThermostatScheduleDevice, 'count').callsFake(async () => (schedule ? 1 : 0));
    sinon.stub(db.Device, 'findOne').callsFake(async () => ({ get: () => thermostat }));
    sinon.stub(db.DeviceParam, 'update').callsFake(async ({ value }, { where }) => {
      if (getParam(where.name)) {
        setParam(where.name, value);
      }
    });
    sinon.stub(db.DeviceParam, 'findOne').callsFake(async ({ where }) => {
      const value = getParam(where.name);
      return value === undefined ? null : { value, update: async (next) => setParam(where.name, next.value) };
    });
  });

  afterEach(() => {
    sinon.restore();
  });

  const scheduleOn = (preset) => {
    const { dayOfWeek } = getCurrentDayAndMinutes(new Date(), 'UTC');
    schedule = {
      transitions: [
        { day_of_week: dayOfWeek, time: '00:00', preset },
        { day_of_week: (dayOfWeek + 1) % 7, time: '00:00', preset: 'eco' },
      ],
    };
  };

  describe('switches', () => {
    const switches = (temperature, on, state) =>
      build({
        params: {
          THERMOSTAT_SWITCH_FEATURE: '["switch-1","switch-2"]',
          THERMOSTAT_TEMPERATURE_FEATURE: 'probe',
          THERMOSTAT_WINDOW_FEATURE: 'window',
        },
        features: {
          'switch-1': { last_value: on[0] },
          'switch-2': { last_value: on[1] },
          probe: { last_value: temperature },
          window: { last_value: 1 },
        },
        state,
      });

    it('should switch them on together, and say it heats', async () => {
      switches(18, [0, 0]);
      await handler.applySchedules();
      expect([valueOf('switch-1'), valueOf('switch-2')]).to.deep.equal([1, 1]);
      expect(ownValue(THERMOSTAT.OPERATING_STATE)).to.equal(THERMOSTAT_OPERATING_STATE.HEATING);
    });

    it('should switch the others on when one fails', async () => {
      switches(18, [0, 0]);
      failing = ['switch-1'];
      await handler.applySchedules();
      expect([valueOf('switch-1'), valueOf('switch-2')]).to.deep.equal([0, 1]);
    });

    it('should keep its last decision inside the band, whatever each switch reads', async () => {
      switches(21, [0, 1], THERMOSTAT_OPERATING_STATE.HEATING);
      await handler.applySchedules();
      expect([valueOf('switch-1'), valueOf('switch-2')]).to.deep.equal([1, 1]);

      switches(21, [1, 0], THERMOSTAT_OPERATING_STATE.IDLE);
      setParam('THERMOSTAT_MANUAL_SETPOINT', '21');
      await handler.applySchedules();
      expect([valueOf('switch-1'), valueOf('switch-2')]).to.deep.equal([0, 0]);
    });

    it('should switch them all off when a window opens', async () => {
      switches(18, [1, 1]);
      await report('window', 0);
      expect([valueOf('switch-1'), valueOf('switch-2')]).to.deep.equal([0, 0]);
    });
  });

  describe('pilot-wire modules', () => {
    const { OFF, FROST_PROTECTION, ECO, COMFORT, COMFORT_1 } = PILOT_WIRE_MODE;
    const orders = () => ['wire-1', 'wire-2', 'wire-3'].map(valueOf);
    const wires = ({ carried = [COMFORT, COMFORT, COMFORT], gladys = false, temperature = 18, ...rest } = {}) => {
      build({
        params: {
          THERMOSTAT_TYPE: gladys ? 'virtual' : 'pilot-wire',
          THERMOSTAT_PILOT_WIRE_FEATURE: '["wire-1","wire-2","wire-3"]',
          THERMOSTAT_TEMPERATURE_FEATURE: gladys ? 'probe' : '',
          THERMOSTAT_WINDOW_FEATURE: 'window',
        },
        features: {
          'wire-1': { last_value: carried[0] },
          'wire-2': { last_value: carried[1] },
          'wire-3': { last_value: carried[2], supported_options: [OFF, ECO, COMFORT].map((value) => ({ value })) },
          probe: { last_value: temperature },
          window: { last_value: 1 },
        },
        ...rest,
      });
      return handler.primeObservedSetpoints();
    };

    it('should send every module the order, each within what it takes', async () => {
      await wires({ preset: THERMOSTAT_PRESET.FROST });
      await handler.applySchedules();
      expect(orders()).to.deep.equal([FROST_PROTECTION, FROST_PROTECTION, OFF]);
    });

    it('should take one decision for all of them inside the band', async () => {
      await wires({
        gladys: true,
        temperature: 21,
        carried: [FROST_PROTECTION, COMFORT, OFF],
        state: THERMOSTAT_OPERATING_STATE.HEATING,
      });
      await handler.applySchedules();
      expect(orders()).to.deep.equal([COMFORT, COMFORT, COMFORT]);
      expect(ownValue(THERMOSTAT.OPERATING_STATE)).to.equal(THERMOSTAT_OPERATING_STATE.HEATING);
    });

    it('should send the others an order pressed on one', async () => {
      await wires();
      await report('wire-2', ECO);
      expect(ownValue(THERMOSTAT.PRESET)).to.equal(THERMOSTAT_PRESET.ECO);
      await handler.applySchedules();
      expect(orders()).to.deep.equal([ECO, ECO, ECO]);
    });

    it('should leave one switched off by hand off, and the others on', async () => {
      await wires();
      await report('wire-2', OFF);
      expect(getParam(DEVICES_OFF)).to.equal('{"wire-2":null}');
      expect(ownValue(THERMOSTAT.MODE)).to.equal(THERMOSTAT_MODE.HEATING);
      expect(broadcasts()).to.equal(1);
      await handler.applySchedules();
      expect(orders()).to.deep.equal([COMFORT, OFF, COMFORT]);
      // An order pressed on another one does not switch it on again.
      await report('wire-1', ECO);
      await handler.applySchedules();
      expect(orders()).to.deep.equal([ECO, OFF, ECO]);
    });

    it('should switch it off again when a pass wrote its order meanwhile', async () => {
      await wires();
      await report('wire-2', OFF);
      house['wire-2'].last_value = COMFORT;
      await handler.applySchedules();
      expect(orders()).to.deep.equal([COMFORT, OFF, COMFORT]);
    });

    it('should follow off then eco in that order, however close', async () => {
      await wires();
      await Promise.all([report('wire-2', OFF), report('wire-2', ECO)]);
      expect(getParam(DEVICES_OFF)).to.equal('');
      expect(ownValue(THERMOSTAT.PRESET)).to.equal(THERMOSTAT_PRESET.ECO);
    });

    it('should follow off then eco in that order when the thermostat was just saved', async () => {
      await wires();
      handler.invalidateDeviceCaches();
      const { get } = handler.gladys.device;
      let release;
      const slow = new Promise((resolve) => {
        release = resolve;
      });
      // The lookup of the first report ends after the one of the second.
      handler.gladys.device.get = fake(async (query) => {
        if (handler.gladys.device.get.callCount === 1) {
          await slow;
        }
        return get(query);
      });
      const off = report('wire-2', OFF);
      // Saved once more: the second report cannot share the first one's lookup.
      handler.invalidateDeviceCaches();
      const eco = report('wire-2', ECO);
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      release();
      await Promise.all([off, eco]);
      expect(getParam(DEVICES_OFF)).to.equal('');
      expect(ownValue(THERMOSTAT.PRESET)).to.equal(THERMOSTAT_PRESET.ECO);
    });

    it('should start again when one is switched on while the last one is switched off', async () => {
      await wires();
      await report('wire-1', OFF);
      await report('wire-2', OFF);
      const { setParam: save } = handler.gladys.device;
      let release;
      const slow = new Promise((resolve) => {
        release = resolve;
      });
      // Stopped, but not marked as stopped from its module yet.
      handler.gladys.device.setParam = fake(async (device, name, value) => {
        if (name === 'THERMOSTAT_MODULE_STOP') {
          await slow;
        }
        return save(device, name, value);
      });
      const off = report('wire-3', OFF);
      while (ownValue(THERMOSTAT.MODE) !== THERMOSTAT_MODE.OFF) {
        // eslint-disable-next-line no-await-in-loop
        await new Promise((resolve) => {
          setImmediate(resolve);
        });
      }
      const on = report('wire-1', COMFORT);
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      release();
      await Promise.all([off, on]);
      expect(ownValue(THERMOSTAT.MODE)).to.equal(THERMOSTAT_MODE.HEATING);
    });

    it('should not lose a module switched off while the thermostat is saved', async () => {
      await wires();
      let release;
      const saving = new Promise((resolve) => {
        release = resolve;
      });
      handler.gladys.device.create = fake(async (device) => {
        await saving;
        thermostat.params = device.params;
        return device;
      });
      setParam(DEVICES_OFF, '{"wire-3":null,"removed-wire":null}');
      const save = handler.createDevice({
        ...thermostat,
        features: [own(THERMOSTAT.TARGET_TEMPERATURE, 21)],
        params: thermostat.params.filter((param) => param.name !== DEVICES_OFF),
      });
      const press = report('wire-2', OFF);
      release();
      await Promise.all([save, press]);
      // One taken out of the thermostat is forgotten.
      expect(JSON.parse(getParam(DEVICES_OFF))).to.deep.equal({ 'wire-3': null, 'wire-2': null });
    });

    it('should keep both aside when two are switched off at the same time', async () => {
      await wires();
      await Promise.all([report('wire-1', OFF), report('wire-2', OFF)]);
      expect(Object.keys(JSON.parse(getParam(DEVICES_OFF))).sort()).to.deep.equal(['wire-1', 'wire-2']);
    });

    it('should stop the thermostat with the last one, and start them all from any', async () => {
      await wires();
      await report('wire-1', OFF);
      await report('wire-2', OFF);
      await report('wire-3', OFF);
      expect(ownValue(THERMOSTAT.MODE)).to.equal(THERMOSTAT_MODE.OFF);
      expect(getParam(DEVICES_OFF)).to.equal('');
      await handler.applySchedules();
      await report('wire-2', COMFORT);
      expect(ownValue(THERMOSTAT.MODE)).to.equal(THERMOSTAT_MODE.HEATING);
      await handler.applySchedules();
      expect(orders()).to.deep.equal([COMFORT, COMFORT, COMFORT]);
    });

    it('should drive one again once an order is pressed on it', async () => {
      await wires();
      await report('wire-2', OFF);
      await report('wire-2', COMFORT_1);
      expect(getParam(DEVICES_OFF)).to.equal('');
      await handler.applySchedules();
      expect(orders()).to.deep.equal([COMFORT, COMFORT_1, COMFORT]);
      // Off and on again under the same hold: the pass still has to run.
      await report('wire-2', OFF);
      handler.triggerApplySchedules.resetHistory();
      await report('wire-2', COMFORT);
      assert.calledOnce(handler.triggerApplySchedules);
    });

    it('should drive it again from the programme next point', async () => {
      await wires({ preset: THERMOSTAT_PRESET.SCHEDULE });
      scheduleOn('comfort');
      await report('wire-2', OFF);
      expect(JSON.parse(getParam(DEVICES_OFF))['wire-2']).to.be.above(Date.now());
      await handler.applySchedules();
      expect(valueOf('wire-2')).to.equal(OFF);
      setParam(DEVICES_OFF, JSON.stringify({ 'wire-2': Date.now() - 1 }));
      await handler.applySchedules();
      expect(valueOf('wire-2')).to.equal(COMFORT);
    });

    it('should drive it again when a preset is picked in Gladys', async () => {
      await wires();
      await report('wire-2', OFF);
      const preset = thermostat.features.find((feature) => feature.type === THERMOSTAT.PRESET);
      await handler.setValue(thermostat, preset, THERMOSTAT_PRESET.ECO);
      await handler.applySchedules();
      expect(orders()).to.deep.equal([ECO, ECO, ECO]);
    });

    it('should ignore the list once every module left is in it, or when it is malformed', async () => {
      await wires({ carried: [OFF, OFF, OFF] });
      setParam(DEVICES_OFF, '{"wire-1":null,"wire-2":null,"wire-3":null}');
      await handler.applySchedules();
      expect(orders()).to.deep.equal([COMFORT, COMFORT, COMFORT]);
      setParam(DEVICES_OFF, 'nope');
      await handler.applySchedules();
      expect(orders()).to.deep.equal([COMFORT, COMFORT, COMFORT]);
    });

    it('should stop a thermostat deleted meanwhile rather than set a module aside', async () => {
      await wires();
      const { get } = handler.gladys.device;
      let reads = 0;
      handler.gladys.device.get = fake(async (query) => {
        reads += query.service ? 1 : 0;
        return query.service && reads > 2 ? [] : get(query);
      });
      await report('wire-2', OFF);
      expect(getParam(DEVICES_OFF)).to.equal(undefined);
      expect(ownValue(THERMOSTAT.MODE)).to.equal(THERMOSTAT_MODE.OFF);
    });

    it('should leave a thermostat deleted, or given other modules, before its turn alone', async () => {
      const others = (device) => ({
        ...device,
        params: [{ name: 'THERMOSTAT_PILOT_WIRE_FEATURE', value: 'other-wire' }],
      });
      const check = async (next) => {
        await wires();
        const { get } = handler.gladys.device;
        let reads = 0;
        handler.gladys.device.get = fake(async (query) => {
          reads += query.service ? 1 : 0;
          const found = await get(query);
          return query.service && reads > 1 ? next(found) : found;
        });
        await report('wire-2', OFF);
        expect(getParam(DEVICES_OFF)).to.equal(undefined);
        expect(ownValue(THERMOSTAT.MODE)).to.equal(THERMOSTAT_MODE.HEATING);
      };
      await check(() => []);
      await check((devices) => devices.map(others));
    });
  });

  describe('real devices', () => {
    const radiators = ({ units = ['celsius', 'celsius'], ...rest } = {}) => {
      build({
        params: {
          THERMOSTAT_TYPE: 'external',
          THERMOSTAT_TARGET_FEATURE: 'setpoint-1',
          THERMOSTAT_POWER_FEATURE: 'power-1',
          THERMOSTAT_WINDOW_FEATURE: 'window',
          THERMOSTAT_OTHER_DEVICES: '[{"target":"setpoint-2","power":"power-2"},{"target":"setpoint-3"}]',
        },
        features: {
          'setpoint-1': { last_value: units[0] === 'fahrenheit' ? 64 : 18, unit: units[0] },
          'setpoint-2': { last_value: units[1] === 'fahrenheit' ? 64 : 18, unit: units[1] },
          'setpoint-3': { last_value: 18, max: 20 },
          'power-1': { last_value: 1 },
          'power-2': { last_value: 1 },
          window: { last_value: 1 },
        },
        ...rest,
      });
      handler.observedPowers.set('power-1', 1);
      handler.observedPowers.set('power-2', 1);
      return handler.primeObservedSetpoints();
    };
    const setpoints = () => ['setpoint-1', 'setpoint-2', 'setpoint-3'].map(valueOf);
    const powers = () => ['power-1', 'power-2'].map(valueOf);

    it('should give each the setpoint, in its unit and its range', async () => {
      await radiators({ units: [DEVICE_FEATURE_UNITS.CELSIUS, DEVICE_FEATURE_UNITS.FAHRENHEIT] });
      await handler.applySchedules();
      expect(setpoints()).to.deep.equal([21, 70, 20]);
    });

    it('should give the others their setpoint when one fails', async () => {
      await radiators();
      failing = ['setpoint-1'];
      await handler.applySchedules();
      expect(setpoints()).to.deep.equal([18, 21, 20]);
    });

    it('should have the others follow a setpoint changed on one', async () => {
      await radiators({ units: [DEVICE_FEATURE_UNITS.CELSIUS, DEVICE_FEATURE_UNITS.FAHRENHEIT] });
      await handler.applySchedules();
      await report('setpoint-2', 66);
      expect(getParam('THERMOSTAT_MANUAL_SETPOINT')).to.equal('19');
      assert.calledOnce(handler.triggerApplySchedules);
      await handler.applySchedules();
      expect(setpoints()).to.deep.equal([19, 66, 19]);
      // What each settled on is no change.
      handler.triggerApplySchedules.resetHistory();
      await report('setpoint-1', 19);
      await report('setpoint-3', 19);
      assert.notCalled(handler.triggerApplySchedules);
    });

    it('should hold a setpoint changed on a device that declares no unit', async () => {
      await radiators();
      await report('setpoint-3', 19);
      expect(getParam('THERMOSTAT_MANUAL_SETPOINT')).to.equal('19');
      await handler.applySchedules();
      expect(setpoints()).to.deep.equal([19, 19, 19]);
    });

    it('should stop them from Gladys when none has a mode nor a power', async () => {
      await radiators();
      setParam('THERMOSTAT_POWER_FEATURE', '');
      setParam('THERMOSTAT_OTHER_DEVICES', '[{"target":"setpoint-2"}]');
      const mode = thermostat.features.find((feature) => feature.type === THERMOSTAT.MODE);
      await handler.setValue(thermostat, mode, THERMOSTAT_MODE.OFF);
      expect(setpoints()).to.deep.equal([7, 7, 18]);
    });

    it('should not hold a setpoint in an unknown unit when the main device cannot be read', async () => {
      await radiators();
      delete house['setpoint-1'];
      await report('setpoint-2', 19);
      expect(getParam('THERMOSTAT_MANUAL_SETPOINT')).to.equal(undefined);
      // Nor when the unit is switched on, stopped or on an Off point.
      thermostat.features = thermostat.features.map((feature) =>
        feature.type === THERMOSTAT.MODE ? { ...feature, last_value: THERMOSTAT_MODE.OFF } : feature,
      );
      handler.selfWrittenSetpoints.set('setpoint-2', 21);
      handler.observedPowers.set('power-2', 0);
      handler.selfWrittenPowers.set('power-2', 0);
      await report('power-2', 1);
      expect(ownValue(THERMOSTAT.MODE)).to.equal(THERMOSTAT_MODE.HEATING);
      expect(getParam('THERMOSTAT_MANUAL_SETPOINT') || '').to.equal('');
    });

    it('should survive a report it cannot follow, and follow the next one', async () => {
      await radiators();
      const { get } = handler.gladys.device;
      handler.gladys.device.get = fake.rejects(new Error('database busy'));
      await report('setpoint-2', 19);
      expect(getParam('THERMOSTAT_MANUAL_SETPOINT')).to.equal(undefined);
      handler.gladys.device.get = get;
      await report('setpoint-2', 20);
      expect(getParam('THERMOSTAT_MANUAL_SETPOINT')).to.equal('20');
    });

    it('should follow a change once repeated, when its thermostat could not be read again', async () => {
      await radiators();
      await handler.applySchedules();
      const { get } = handler.gladys.device;
      const reportWithSecondReadFailing = async (selector, value) => {
        let reads = 0;
        handler.gladys.device.get = fake(async (query) => {
          reads += query.service ? 1 : 0;
          if (query.service && reads === 2) {
            throw new Error('database busy');
          }
          return get(query);
        });
        await report(selector, value);
        handler.gladys.device.get = get;
      };
      await reportWithSecondReadFailing('setpoint-2', 19);
      expect(getParam('THERMOSTAT_MANUAL_SETPOINT')).to.equal(undefined);
      await report('setpoint-2', 19);
      expect(getParam('THERMOSTAT_MANUAL_SETPOINT')).to.equal('19');

      await reportWithSecondReadFailing('power-2', 0);
      expect(getParam(DEVICES_OFF)).to.equal(undefined);
      await report('power-2', 0);
      expect(getParam(DEVICES_OFF)).to.equal('{"setpoint-2":null}');
    });

    it('should follow a setpoint once repeated, when the main device was missing', async () => {
      await radiators();
      const main = house['setpoint-1'];
      delete house['setpoint-1'];
      await report('setpoint-2', 19);
      expect(getParam('THERMOSTAT_MANUAL_SETPOINT')).to.equal(undefined);
      house['setpoint-1'] = main;
      await report('setpoint-2', 19);
      expect(getParam('THERMOSTAT_MANUAL_SETPOINT')).to.equal('19');
    });

    it('should follow a unit switched on again after a stop that failed halfway', async () => {
      await radiators();
      await handler.applySchedules();
      const { setParam: save } = handler.gladys.device;
      // The last unit on: the thermostat is stopped, then the hold cannot be dropped.
      setParam('THERMOSTAT_OTHER_DEVICES', '');
      handler.gladys.device.setParam = fake.rejects(new Error('database busy'));
      await report('power-1', 0);
      expect(ownValue(THERMOSTAT.MODE)).to.equal(THERMOSTAT_MODE.OFF);
      handler.gladys.device.setParam = save;
      await report('power-1', 1);
      expect(ownValue(THERMOSTAT.MODE)).to.equal(THERMOSTAT_MODE.HEATING);
    });

    it('should leave the others on their setpoint on a hold whose unit cannot be read', async () => {
      await radiators();
      setParam('THERMOSTAT_MANUAL_SETPOINT', '70');
      const { get } = handler.gladys.device;
      handler.gladys.device.get = fake(async (query) => {
        if (query.device_feature_selectors === 'setpoint-1') {
          throw new Error('database busy');
        }
        return get(query);
      });
      await handler.applySchedules();
      expect(setpoints()).to.deep.equal([18, 18, 18]);
      delete house['setpoint-1'];
      handler.gladys.device.get = get;
      await handler.applySchedules();
      expect([valueOf('setpoint-2'), valueOf('setpoint-3')]).to.deep.equal([18, 18]);
    });

    it('should drive one switched on again right after a restart', async () => {
      await radiators();
      setParam(DEVICES_OFF, '{"setpoint-2":null}');
      house['power-2'].last_value = 0;
      handler.observedPowers.clear();
      await handler.primeObservedSetpoints();
      // The others keep no reference: a house losing power is no stop.
      expect([...handler.observedPowers]).to.deep.equal([['power-2', 0]]);
      await handler.applySchedules();
      await report('power-2', 1);
      expect(getParam(DEVICES_OFF)).to.equal('');
      await handler.applySchedules();
      expect(powers()).to.deep.equal([1, 1]);
    });

    it('should follow off then on in that order, however close', async () => {
      await radiators();
      await handler.applySchedules();
      await Promise.all([report('power-2', 0), report('power-2', 1)]);
      expect(getParam(DEVICES_OFF)).to.equal('');
    });

    it('should stop each by its own means when a window opens', async () => {
      await radiators();
      await report('window', 0);
      expect(powers()).to.deep.equal([0, 0]);
      expect(setpoints()).to.deep.equal([18, 18, 7]);
      house['power-2'].last_value = 1;
      await handler.applySchedules();
      expect(powers()).to.deep.equal([0, 0]);
    });

    it('should stop and start them all from Gladys', async () => {
      await radiators();
      const mode = thermostat.features.find((feature) => feature.type === THERMOSTAT.MODE);
      await handler.setValue(thermostat, mode, THERMOSTAT_MODE.OFF);
      expect(powers()).to.deep.equal([0, 0]);
      expect(valueOf('setpoint-3')).to.equal(7);
      await handler.applySchedules();
      await handler.setValue(thermostat, { ...mode, last_value: THERMOSTAT_MODE.OFF }, THERMOSTAT_MODE.HEATING);
      expect(powers()).to.deep.equal([1, 1]);
    });

    it('should leave one powered off by hand off, and drive it again once powered on', async () => {
      await radiators();
      await handler.applySchedules();
      await report('power-2', 0);
      expect(getParam(DEVICES_OFF)).to.equal('{"setpoint-2":null}');
      expect(ownValue(THERMOSTAT.MODE)).to.equal(THERMOSTAT_MODE.HEATING);
      await report('setpoint-1', 19);
      await handler.applySchedules();
      expect(powers()).to.deep.equal([1, 0]);
      expect(setpoints()).to.deep.equal([19, 21, 19]);
      await report('power-2', 1);
      expect(getParam(DEVICES_OFF)).to.equal('');
      await handler.applySchedules();
      expect(setpoints()).to.deep.equal([19, 19, 19]);
    });

    it('should set one aside until the next point of the programme', async () => {
      await radiators({ preset: THERMOSTAT_PRESET.SCHEDULE });
      scheduleOn('comfort');
      await report('power-2', 0);
      expect(JSON.parse(getParam(DEVICES_OFF))['setpoint-2']).to.be.above(Date.now());
    });

    it('should stop the thermostat with the last one', async () => {
      await radiators();
      setParam('THERMOSTAT_OTHER_DEVICES', '[{"target":"setpoint-2","power":"power-2"}]');
      await report('power-2', 0);
      await report('power-1', 0);
      expect(ownValue(THERMOSTAT.MODE)).to.equal(THERMOSTAT_MODE.OFF);
      // Switched on from the second one, on the setpoint it carries.
      await handler.applySchedules();
      handler.selfWrittenSetpoints.set('setpoint-2', 21);
      house['setpoint-2'].last_value = 22;
      await report('power-2', 1);
      expect(ownValue(THERMOSTAT.MODE)).to.equal(THERMOSTAT_MODE.HEATING);
      expect(getParam('THERMOSTAT_MANUAL_SETPOINT')).to.equal('22');
    });

    it('should undo for all of them what kept the thermostat on during an Off point', async () => {
      await radiators({ preset: THERMOSTAT_PRESET.SCHEDULE });
      scheduleOn('off');
      setParam('THERMOSTAT_MANUAL_SETPOINT', '22');
      await report('power-2', 0);
      expect(getParam('THERMOSTAT_MANUAL_SETPOINT')).to.equal('');
      expect(getParam(DEVICES_OFF)).to.equal(undefined);
      await handler.applySchedules();
      expect(powers()).to.deep.equal([0, 0]);
    });
  });
});

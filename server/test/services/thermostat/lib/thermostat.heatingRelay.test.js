const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { fake, assert } = sinon;

const ThermostatHandler = require('../../../../services/thermostat/lib');
const { drivesSwitch, releaseHeatingRelay } = require('../../../../services/thermostat/lib/thermostat.heatingRelay');

const thermostat = (params) => ({
  id: 'stove-id',
  selector: 'stove',
  features: [],
  params: Object.keys(params).map((name) => ({ name, value: params[name] })),
});
const stove = () => thermostat({ THERMOSTAT_TYPE: 'external', THERMOSTAT_RELAY_FEATURE: 'stove-relay' });

describe('thermostat.drivesSwitch', () => {
  it('should count the relay and the power of a real thermostat only', () => {
    const power = { THERMOSTAT_POWER_FEATURE: 'stove-relay' };
    expect(drivesSwitch(stove(), 'stove-relay')).to.equal(true);
    expect(drivesSwitch(thermostat({ THERMOSTAT_TYPE: 'external', ...power }), 'stove-relay')).to.equal(true);
    expect(drivesSwitch(thermostat({ THERMOSTAT_TYPE: 'virtual', ...power }), 'stove-relay')).to.equal(false);
  });

  it('should count the switch of a virtual thermostat only', () => {
    const switched = { THERMOSTAT_SWITCH_FEATURE: 'stove-relay' };
    expect(drivesSwitch(thermostat(switched), 'stove-relay')).to.equal(true);
    expect(drivesSwitch(thermostat({ ...switched, THERMOSTAT_TYPE: 'external' }), 'stove-relay')).to.equal(false);
    expect(drivesSwitch(thermostat({ ...switched, THERMOSTAT_TYPE: 'pilot-wire' }), 'stove-relay')).to.equal(false);
    expect(drivesSwitch(thermostat({ ...switched, THERMOSTAT_PILOT_WIRE_FEATURE: 'wire' }), 'stove-relay')).to.equal(
      false,
    );
  });

  it('should not count a thermostat with no params', () => {
    expect(drivesSwitch({ params: [] }, 'stove-relay')).to.equal(false);
  });
});

describe('thermostat.releaseHeatingRelay', () => {
  // `devices`: the thermostats left in the database after the change.
  const buildHandler = ({ devices = [], relay = { selector: 'stove-relay', last_value: 1 } } = {}) => {
    const state = { devices };
    const gladys = {
      device: {
        get: fake(async (query) => {
          if (query.service) {
            return state.devices;
          }
          return relay && query.device_feature_selectors === relay.selector ? [{ features: [relay] }] : [];
        }),
        setValue: fake(async (device, feature, value) => {
          feature.last_value = value;
        }),
      },
      variable: { getValue: fake.resolves(null) },
    };
    return { handler: new ThermostatHandler(gladys, 'service-id'), gladys, state, relay };
  };

  afterEach(() => {
    sinon.restore();
  });

  it('should open the relay and forget it', async () => {
    const { handler, relay } = buildHandler();
    await releaseHeatingRelay.call(handler, stove());
    expect(relay.last_value).to.equal(0);
    expect(handler.selfWrittenPowers.get('stove-relay')).to.equal(0);
    expect(handler.releasedRelays.size).to.equal(0);
  });

  it('should switch off a relay whose switching on is not reported yet', async () => {
    const { handler, gladys } = buildHandler({ relay: { selector: 'stove-relay', last_value: 0 } });
    await releaseHeatingRelay.call(handler, stove());
    assert.calledOnce(gladys.device.setValue);
    expect(gladys.device.setValue.firstCall.args[2]).to.equal(0);
  });

  it('should keep a newer release when an older one ends', async () => {
    const { handler, gladys } = buildHandler();
    let finishWrite;
    gladys.device.setValue = fake(
      () =>
        new Promise((resolve) => {
          finishWrite = resolve;
        }),
    );
    const older = releaseHeatingRelay.call(handler, stove());
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    // Taken back, then released again while a pass runs.
    const newer = [{}];
    handler.releasedRelays.set('stove-relay', newer);
    finishWrite();
    await older;
    expect(handler.releasedRelays.get('stove-relay')).to.equal(newer);
  });

  it('should do nothing for a thermostat with no relay', async () => {
    const { handler, gladys } = buildHandler();
    await releaseHeatingRelay.call(handler, thermostat({ THERMOSTAT_TYPE: 'external' }));
    await releaseHeatingRelay.call(handler, {});
    assert.notCalled(gladys.device.get);
  });

  it('should leave a relay a thermostat still drives', async () => {
    const { handler, gladys } = buildHandler({ devices: [stove()] });
    await releaseHeatingRelay.call(handler, stove());
    assert.notCalled(gladys.device.setValue);
    expect(handler.releasedRelays.size).to.equal(0);
  });

  it('should forget a relay that no longer exists', async () => {
    const { handler, gladys } = buildHandler({ relay: null });
    await releaseHeatingRelay.call(handler, stove());
    assert.notCalled(gladys.device.setValue);
    expect(handler.releasedRelays.size).to.equal(0);
  });

  it('should try a failed write again after the next pass, with no thermostat left', async () => {
    const { handler, gladys, relay, state } = buildHandler();
    state.devices = null;
    const { setValue } = gladys.device;
    gladys.device.setValue = fake.rejects(new Error('offline'));
    await releaseHeatingRelay.call(handler, stove());
    expect(handler.releasedRelays.size).to.equal(1);

    gladys.device.setValue = setValue;
    await handler.applySchedules();
    expect(relay.last_value).to.equal(0);
    expect(handler.releasedRelays.size).to.equal(0);
  });

  it('should switch nothing after a pass when no relay was released', async () => {
    const { handler, gladys } = buildHandler();
    await handler.applySchedules();
    assert.notCalled(gladys.device.setValue);
    expect(handler.runningPasses.size).to.equal(0);
  });

  it('should try again after a failed lookup', async () => {
    const { handler, gladys } = buildHandler();
    gladys.device.get = fake.rejects(new Error('locked'));
    await releaseHeatingRelay.call(handler, stove());
    expect(handler.releasedRelays.size).to.equal(1);
  });

  it('should open the relay again when a pass running meanwhile ends', async () => {
    const { handler, gladys, state } = buildHandler();
    // The pass read the thermostat before it was deleted, and waits.
    let resume;
    gladys.variable.getValue = fake(
      () =>
        new Promise((resolve) => {
          resume = resolve;
        }),
    );
    state.devices = [thermostat({})];
    const pass = handler.applySchedules();
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    state.devices = [];
    await releaseHeatingRelay.call(handler, stove());
    assert.calledOnce(gladys.device.setValue);
    expect(handler.releasedRelays.size).to.equal(1);

    // Closed by the pass, whose report has not come back: the relay still reads off.
    resume(null);
    await pass;
    assert.calledTwice(gladys.device.setValue);
    expect(gladys.device.setValue.secondCall.args[2]).to.equal(0);
    expect(handler.releasedRelays.size).to.equal(0);
  });
});

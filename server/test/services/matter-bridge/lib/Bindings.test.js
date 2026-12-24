const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { Bindings, isRemoteChange } = require('../../../../services/matter-bridge/lib/Bindings');
const { buildEndpoints } = require('../../../../services/matter-bridge/lib/buildEndpoints');
const { planDevice } = require('../../../../services/matter-bridge/lib/planDevice');
const { toLevel } = require('../../../../services/matter-bridge/lib/converters');
const {
  EXPRESSED_STATE,
  MOVEMENT_STATUS,
  COVER_MOVEMENT_TIMEOUT_MS,
} = require('../../../../services/matter-bridge/lib/constants');
const { createMatter, feature, createContext } = require('../fakes');

const REMOTE = { fabric: 1 };

describe('Matter bridge Bindings', () => {
  let gladys;
  let bindings;
  let clock;
  const matter = createMatter();
  const binary = feature('light-binary', 'light', 'binary');
  const brightness = feature('light-brightness', 'light', 'brightness');
  const level = feature('light-battery', 'battery', 'integer');
  const device = { id: 'light-id', name: 'Light', selector: 'light', features: [binary, brightness, level] };
  let built;

  beforeEach(() => {
    clock = sinon.useFakeTimers();
    gladys = {
      stateManager: { get: sinon.stub().returns(null) },
      device: { setValue: sinon.stub().resolves() },
    };
    bindings = new Bindings(gladys, 100);
    built = buildEndpoints(matter, device, planDevice(device), createContext({ 'light-brightness': 50 }));
    bindings.add(device, built);
  });

  afterEach(() => {
    sinon.restore();
  });

  it('should tell remote changes apart', () => {
    expect(isRemoteChange(undefined)).to.equal(false);
    expect(isRemoteChange({ fabric: undefined })).to.equal(false);
    expect(isRemoteChange({ fabric: 2 })).to.equal(true);
  });

  it('should forward a Matter command to Gladys at once', () => {
    built.children[0].state.onOff.onOff = false;
    built.children[0].events.onOff.onOff$Changed.emit(false, true, REMOTE);
    sinon.assert.calledOnceWithExactly(gladys.device.setValue, device, binary, 0);
  });

  it('should send a command with the feature and the device Gladys holds now', async () => {
    const currentFeature = { ...binary, device_id: 'light-id', external_id: 'new-external-id' };
    const currentDevice = { ...device, params: [{ name: 'NEW', value: '1' }] };
    gladys.stateManager.get.withArgs('deviceFeature', 'light-binary').returns(currentFeature);
    gladys.stateManager.get.withArgs('deviceById', 'light-id').returns(currentDevice);
    await bindings.command(device, binary, 1);
    sinon.assert.calledOnceWithExactly(gladys.device.setValue, currentDevice, currentFeature, 1);
  });

  it('should put the Matter state back when Gladys cannot apply a command', async () => {
    gladys.stateManager.get.withArgs('deviceFeature', 'light-binary').returns({ ...binary, last_value: 0 });
    gladys.device.setValue.rejects(new Error('device unreachable'));
    // The controller wrote its value on the endpoint before the command was sent.
    built.children[0].state.onOff.onOff = true;
    await bindings.command(device, binary, 1);
    expect(built.children[0].state.onOff.onOff).to.equal(false);
  });

  it('should keep the Matter state of a command that reached the device', async () => {
    gladys.stateManager.get.withArgs('deviceFeature', 'light-binary').returns({ ...binary, last_value: 0 });
    const error = new Error('state not saved');
    error.deviceDriven = true;
    gladys.device.setValue.rejects(error);
    built.children[0].state.onOff.onOff = true;
    await bindings.command(device, binary, 1);
    expect(built.children[0].state.onOff.onOff).to.equal(true);
  });

  it('should keep the Matter state of a failed command when Gladys knows no value', async () => {
    gladys.device.setValue.rejects(new Error('device unreachable'));
    gladys.stateManager.get.withArgs('deviceFeature', 'light-binary').returns({ ...binary, last_value: null });
    built.children[0].state.onOff.onOff = true;
    await bindings.command(device, binary, 1);
    gladys.stateManager.get.withArgs('deviceFeature', 'light-binary').returns(null);
    await bindings.command(device, binary, 1);
    expect(built.children[0].state.onOff.onOff).to.equal(true);
  });

  it('should not write a Gladys state over a Matter change waiting to be sent', async () => {
    const [endpoint] = built.children;
    // The user sets the lamp to 60 % in a Matter app...
    endpoint.state.levelControl.currentLevel = toLevel(60, brightness);
    endpoint.events.levelControl.currentLevel$Changed.emit(toLevel(60, brightness), toLevel(30, brightness), REMOTE);
    // ...while the echo of the 30 % asked a second before comes from the lamp.
    await bindings.push({ device_feature: 'light-brightness', last_value: 30 });
    expect(endpoint.state.levelControl.currentLevel).to.equal(toLevel(60, brightness));
    clock.tick(100);
    sinon.assert.calledOnceWithExactly(gladys.device.setValue, device, brightness, 60);
    // Once the command is sent, the states of the feature are pushed again.
    await bindings.push({ device_feature: 'light-brightness', last_value: 30 });
    expect(endpoint.state.levelControl.currentLevel).to.equal(toLevel(30, brightness));
  });

  it('should ignore the changes the bridge makes itself', () => {
    built.children[0].events.onOff.onOff$Changed.emit(true, false, {});
    sinon.assert.notCalled(gladys.device.setValue);
  });

  it('should only forward the last of a series of level changes', () => {
    built.children[0].state.levelControl.currentLevel = 100;
    built.children[0].events.levelControl.currentLevel$Changed.emit(100, 50, REMOTE);
    built.children[0].state.levelControl.currentLevel = 254;
    built.children[0].events.levelControl.currentLevel$Changed.emit(254, 100, REMOTE);
    clock.tick(100);
    sinon.assert.calledOnce(gladys.device.setValue);
    expect(gladys.device.setValue.firstCall.args[2]).to.equal(100);
  });

  it('should not send a value the listener could not compute', async () => {
    await bindings.command(device, brightness, null);
    sinon.assert.notCalled(gladys.device.setValue);
  });

  it('should skip listeners whose cluster the endpoint does not have', () => {
    const lightOnly = { id: 'x', name: 'X', selector: 'x', features: [feature('x-binary', 'light', 'binary')] };
    const other = buildEndpoints(matter, lightOnly, planDevice(lightOnly), createContext({}));
    delete other.children[0].events.onOff;
    bindings.add(lightOnly, other);
    expect(bindings.cleanups.get('x')).to.have.lengthOf(1);
  });

  it('should push Gladys states to Matter', async () => {
    await bindings.push({ device_feature: 'light-brightness', last_value: 100 });
    expect(built.children[0].state.levelControl.currentLevel).to.equal(254);
    await bindings.push({ device_feature: 'light-battery', last_value: 15 });
    expect(built.root.state.powerSource.batPercentRemaining).to.equal(30);
  });

  it('should not send a state pushed to Matter back to Gladys', async () => {
    await bindings.push({ device_feature: 'light-binary', last_value: 0 });
    await bindings.push({ device_feature: 'light-brightness', last_value: 10 });
    clock.tick(100);
    expect(built.children[0].state.onOff.onOff).to.equal(false);
    sinon.assert.notCalled(gladys.device.setValue);
  });

  it('should push the battery to every endpoint carrying it', async () => {
    const alarms = {
      id: 'alarms-id',
      name: 'Alarms',
      selector: 'alarms',
      features: [
        feature('alarms-s1', 'smoke-sensor', 'binary'),
        feature('alarms-s2', 'smoke-sensor', 'binary'),
        feature('alarms-battery', 'battery', 'integer'),
      ],
    };
    const alarmsBuilt = buildEndpoints(matter, alarms, planDevice(alarms), createContext({}));
    bindings.add(alarms, alarmsBuilt);
    await bindings.push({ device_feature: 'alarms-battery', last_value: 15 });
    const [first, second] = alarmsBuilt.children;
    expect(first.state.powerSource.batPercentRemaining).to.equal(30);
    expect(second.state.powerSource.batPercentRemaining).to.equal(30);
    bindings.remove('alarms-id');
    expect(bindings.byFeature.has('alarms-battery')).to.equal(false);
  });

  it('should ignore states of unknown features or without value', async () => {
    const set = sinon.spy(built.children[0], 'set');
    await bindings.push({ device_feature: 'unknown', last_value: 1 });
    await bindings.push({ device_feature: 'light-binary', last_value: null });
    sinon.assert.notCalled(set);
  });

  it('should ignore states the adapter has nothing to forward for', async () => {
    const coverDevice = { id: 'c', name: 'C', selector: 'c', features: [feature('c-state', 'shutter', 'state')] };
    const cover = buildEndpoints(matter, coverDevice, planDevice(coverDevice), createContext({}));
    bindings.add(coverDevice, cover);
    const set = sinon.spy(cover.children[0], 'set');
    await bindings.push({ device_feature: 'c-state', last_value: 1 });
    sinon.assert.notCalled(set);
  });

  it('should survive an endpoint refusing a state', async () => {
    sinon.stub(built.children[0], 'set').rejects(new Error('constraint'));
    await bindings.push({ device_feature: 'light-binary', last_value: 1 });
  });

  it('should push states one at a time, each one from the state the previous one left', async () => {
    const smoke = feature('alarm-smoke', 'smoke-sensor', 'binary');
    const co = feature('alarm-co', 'co-sensor', 'binary');
    const alarmDevice = { id: 'alarm', name: 'Alarm', selector: 'alarm', features: [smoke, co] };
    const alarm = buildEndpoints(matter, alarmDevice, planDevice(alarmDevice), createContext({}));
    bindings.add(alarmDevice, alarm);
    // Like matter.js, a state is applied some time after it is set.
    const [endpoint] = alarm.children;
    const { set } = endpoint;
    endpoint.set = async (patch) => {
      await Promise.resolve();
      await Promise.resolve();
      return set.call(endpoint, patch);
    };
    await Promise.all([
      bindings.push({ device_feature: 'alarm-smoke', last_value: 1 }),
      bindings.push({ device_feature: 'alarm-co', last_value: 1 }),
    ]);
    expect(endpoint.state.smokeCoAlarm.expressedState).to.equal(EXPRESSED_STATE.SMOKE_ALARM);
  });

  it('should keep pushing states after an endpoint refused one', async () => {
    sinon
      .stub(built.children[0], 'set')
      .onFirstCall()
      .rejects(new Error('constraint'))
      .callThrough();
    await Promise.all([
      bindings.push({ device_feature: 'light-binary', last_value: 1 }),
      bindings.push({ device_feature: 'light-binary', last_value: 0 }),
    ]);
    expect(built.children[0].state.onOff.onOff).to.equal(false);
  });

  it('should keep pushing states after the state of an endpoint could not be read', async () => {
    const [endpoint] = built.children;
    const { state } = endpoint;
    let reads = 0;
    // Like an endpoint being reset: reading its state throws once.
    Object.defineProperty(endpoint, 'state', {
      configurable: true,
      get: () => {
        reads += 1;
        if (reads === 1) {
          throw new Error('endpoint is resetting');
        }
        return state;
      },
    });
    await Promise.all([
      bindings.push({ device_feature: 'light-binary', last_value: 1 }),
      bindings.push({ device_feature: 'light-binary', last_value: 0 }),
    ]);
    expect(state.onOff.onOff).to.equal(false);
  });

  it('should keep pushing states after a push rejected', async () => {
    sinon
      .stub(bindings, 'pushNow')
      .onFirstCall()
      .rejects(new Error('unexpected'))
      .callThrough();
    await bindings.push({ device_feature: 'light-binary', last_value: 1 }).catch(() => null);
    await bindings.push({ device_feature: 'light-binary', last_value: 0 });
    expect(built.children[0].state.onOff.onOff).to.equal(false);
  });

  describe('settle', () => {
    const shutterDevice = {
      id: 'shutter-id',
      name: 'Shutter',
      selector: 'shutter',
      features: [feature('shutter-position', 'shutter', 'position'), feature('shutter-state', 'shutter', 'state')],
    };
    let shutter;

    beforeEach(() => {
      shutter = buildEndpoints(
        matter,
        shutterDevice,
        planDevice(shutterDevice),
        createContext({ 'shutter-position': 50 }),
      );
      bindings.add(shutterDevice, shutter);
      // Apple Home asked to open the shutter, half closed.
      Object.assign(shutter.children[0].state.windowCovering, {
        operationalStatus: { global: MOVEMENT_STATUS.OPENING, lift: MOVEMENT_STATUS.OPENING, tilt: 0 },
        targetPositionLiftPercent100ths: 0,
      });
    });

    it('should end a movement no position came for, the delay starting again with each position', async () => {
      const { windowCovering } = shutter.children[0].state;
      bindings.settleLater('shutter-position');
      clock.tick(COVER_MOVEMENT_TIMEOUT_MS - 1);
      await bindings.push({ device_feature: 'shutter-position', last_value: 55 });
      clock.tick(COVER_MOVEMENT_TIMEOUT_MS - 1);
      await bindings.pushes;
      expect(shutter.children[0].state.windowCovering.operationalStatus.lift).to.equal(MOVEMENT_STATUS.OPENING);
      expect(windowCovering.targetPositionLiftPercent100ths).to.equal(0);
      clock.tick(1);
      await bindings.pushes;
      expect(shutter.children[0].state.windowCovering).to.include({
        currentPositionLiftPercent100ths: 4500,
        targetPositionLiftPercent100ths: 4500,
      });
      expect(shutter.children[0].state.windowCovering.operationalStatus.lift).to.equal(MOVEMENT_STATUS.STOPPED);
      expect(bindings.settles.size).to.equal(0);
    });

    it('should end at once a movement Gladys could not start', async () => {
      const position = shutterDevice.features[0];
      gladys.stateManager.get.withArgs('deviceFeature', 'shutter-position').returns({ ...position, last_value: 50 });
      gladys.device.setValue.rejects(new Error('device unreachable'));
      bindings.settleLater('shutter-position');
      await bindings.command(shutterDevice, position, 100);
      clock.tick(0);
      await bindings.pushes;
      expect(shutter.children[0].state.windowCovering).to.include({
        currentPositionLiftPercent100ths: 5000,
        targetPositionLiftPercent100ths: 5000,
      });
      expect(shutter.children[0].state.windowCovering.operationalStatus.lift).to.equal(MOVEMENT_STATUS.STOPPED);
    });

    it('should leave a cover that stopped meanwhile as it is', async () => {
      bindings.settleLater('shutter-position');
      await bindings.push({ device_feature: 'shutter-position', last_value: 100 });
      const set = sinon.spy(shutter.children[0], 'set');
      clock.tick(COVER_MOVEMENT_TIMEOUT_MS);
      await bindings.pushes;
      sinon.assert.notCalled(set);
    });

    it('should only wait for the features an adapter settles', () => {
      bindings.settleLater('shutter-state');
      bindings.settleLater('light-binary');
      bindings.settleLater('unknown');
      expect(bindings.settles.size).to.equal(0);
    });

    it('should drop the wait of a device it forgets', async () => {
      bindings.settleLater('shutter-position');
      bindings.remove('shutter-id');
      expect(bindings.settles.size).to.equal(0);
      const set = sinon.spy(shutter.children[0], 'set');
      clock.tick(COVER_MOVEMENT_TIMEOUT_MS);
      await bindings.pushes;
      sinon.assert.notCalled(set);
    });

    it('should keep pushing states after a settle the endpoint refused', async () => {
      sinon
        .stub(shutter.children[0], 'set')
        .onFirstCall()
        .rejects(new Error('closed'))
        .callThrough();
      bindings.settleLater('shutter-position');
      clock.tick(COVER_MOVEMENT_TIMEOUT_MS);
      await bindings.push({ device_feature: 'light-binary', last_value: 0 });
      expect(built.children[0].state.onOff.onOff).to.equal(false);
    });
  });

  it('should forget a device, its listeners and pending commands', () => {
    built.children[0].events.levelControl.currentLevel$Changed.emit(1, 50, REMOTE);
    bindings.remove('light-id');
    clock.tick(100);
    sinon.assert.notCalled(gladys.device.setValue);
    expect(bindings.byFeature.size).to.equal(0);
    expect(built.children[0].events.onOff.onOff$Changed.handlers.size).to.equal(0);
    bindings.remove('unknown');
  });

  it('should forget every device', () => {
    bindings.clear();
    expect(bindings.cleanups.size).to.equal(0);
  });

  it('should use the default debounce delay', () => {
    expect(new Bindings(gladys).debounceMs).to.equal(300);
  });
});

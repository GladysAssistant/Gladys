const os = require('os');
const path = require('path');
const fse = require('fs-extra');
const { expect } = require('chai');

const sinon = require('sinon').createSandbox();

const logger = require('../../../../utils/logger');
const { loadMatter, MATTER_LOG_LEVEL } = require('../../../../services/matter-bridge/lib/loadMatter');
const { planDevice } = require('../../../../services/matter-bridge/lib/planDevice');
const { buildEndpoints, endpointNumbers } = require('../../../../services/matter-bridge/lib/buildEndpoints');
const { Bindings, isRemoteChange } = require('../../../../services/matter-bridge/lib/Bindings');
const MatterBridge = require('../../../../services/matter-bridge/lib/MatterBridge');
const { COVER_STATE } = require('../../../../utils/constants');
const {
  AIR_QUALITY,
  EXPRESSED_STATE,
  COMMISSIONING_WINDOW_NOT_OPEN,
  MOVEMENT_STATUS,
} = require('../../../../services/matter-bridge/lib/constants');
const { feature, createContext } = require('../fakes');

// matter.js is a dependency of the service only: it is resolved from the service folder.
const SERVICE_PATH = path.join(__dirname, '../../../../services/matter-bridge');
// eslint-disable-next-line import/no-dynamic-require
const { MdnsService } = require(require.resolve('@matter/main/protocol', { paths: [SERVICE_PATH] }));
// eslint-disable-next-line import/no-dynamic-require
const { AdministratorCommissioning } = require(require.resolve('@matter/main/clusters', { paths: [SERVICE_PATH] }));

// Every other test of the bridge runs on fakes of matter.js. This one builds the endpoints of each
// adapter on the real matter.js, on a node that never goes online: it checks what the fakes
// cannot, the device types and behaviors, their features and mandatory attributes, and the
// observables the bindings listen to.

/**
 * @description Build a Gladys device.
 * @param {string} id - Device id, also its selector.
 * @param {Array} features - Features of the device.
 * @returns {object} The device.
 * @example
 * device('plug', [feature('plug-on', 'switch', 'binary')]);
 */
function device(id, features) {
  return { id, selector: id, name: id, model: 'Model', features };
}

const DEVICES = [
  device('on-off-light', [feature('on-off-light-binary', 'light', 'binary')]),
  device('dimmable-light', [
    feature('dimmable-light-binary', 'light', 'binary'),
    feature('dimmable-light-brightness', 'light', 'brightness'),
  ]),
  device('white-light', [
    feature('white-light-binary', 'light', 'binary'),
    feature('white-light-temperature', 'light', 'temperature', { min: 0, max: 100 }),
  ]),
  // A lamp whose range is in mireds, as zigbee2mqtt gives it for many IKEA bulbs.
  device('ikea-light', [
    feature('ikea-light-binary', 'light', 'binary'),
    feature('ikea-light-temperature', 'light', 'temperature', { min: 250, max: 454 }),
  ]),
  device('color-light', [
    feature('color-light-binary', 'light', 'binary'),
    feature('color-light-brightness', 'light', 'brightness'),
    feature('color-light-color', 'light', 'color', { min: 0, max: 16777215 }),
  ]),
  device('plug', [feature('plug-binary', 'switch', 'binary')]),
  device('shutter', [feature('shutter-position', 'shutter', 'position'), feature('shutter-state', 'shutter', 'state')]),
  device('curtain', [feature('curtain-state', 'curtain', 'state')]),
  device('door', [feature('door-contact', 'opening-sensor', 'binary')]),
  device('leak', [feature('leak-water', 'leak-sensor', 'binary')]),
  device('motion', [feature('motion-motion', 'motion-sensor', 'binary')]),
  device('presence', [feature('presence-presence', 'presence-sensor', 'binary')]),
  device('climate', [
    feature('climate-temperature', 'temperature-sensor', 'decimal', { unit: 'celsius', min: -40, max: 80 }),
    feature('climate-humidity', 'humidity-sensor', 'decimal'),
    feature('climate-pressure', 'pressure-sensor', 'decimal', { unit: 'hpa', min: 300, max: 1100 }),
    feature('climate-battery', 'battery', 'integer'),
  ]),
  device('lux', [feature('lux-lux', 'light-sensor', 'decimal', { min: 0, max: 100000 })]),
  device('alarm', [
    feature('alarm-smoke', 'smoke-sensor', 'binary'),
    feature('alarm-co', 'co-sensor', 'binary'),
    feature('alarm-battery', 'battery', 'integer'),
  ]),
  device('mains-alarm', [feature('mains-alarm-smoke', 'smoke-sensor', 'binary')]),
  device('air', [
    feature('air-pm25', 'pm25-sensor', 'decimal', { max: 1000 }),
    feature('air-pm10', 'pm10-sensor', 'decimal', { max: 1000 }),
    feature('air-co2', 'co2-sensor', 'integer', { max: 10000 }),
  ]),
];

// Last values of the features: the endpoints are built with a known state, as on a running Gladys.
const VALUES = {
  'on-off-light-binary': 1,
  'dimmable-light-binary': 1,
  'dimmable-light-brightness': 40,
  'white-light-binary': 0,
  'white-light-temperature': 30,
  'ikea-light-binary': 1,
  'ikea-light-temperature': 370,
  'color-light-binary': 1,
  'color-light-brightness': 80,
  'color-light-color': 0xff8800,
  'plug-binary': 0,
  'shutter-position': 60,
  'door-contact': 1,
  'leak-water': 0,
  'motion-motion': 1,
  'presence-presence': 0,
  'climate-temperature': 21.5,
  'climate-humidity': 48,
  'climate-pressure': 1013,
  'climate-battery': 7,
  'lux-lux': 350,
  'alarm-smoke': 0,
  'alarm-co': 0,
  'alarm-battery': 90,
  'mains-alarm-smoke': 0,
  // A very poor air quality: an extended level of the AirQuality cluster.
  'air-pm25': 60,
  'air-co2': 1500,
};

describe('Matter bridge on the real matter.js', function realMatter() {
  this.timeout(60000);

  let matter;
  let mdnsService;
  let storagePath;
  let server;
  let aggregator;
  let levelAfterLoad;
  const built = new Map();

  /**
   * @description Build the endpoints of a device and put them on the aggregator, as the bridge does.
   * @param {object} gladysDevice - Gladys device.
   * @returns {Promise<object>} The endpoints of the device, from buildEndpoints.
   * @example
   * const endpoints = await expose(DEVICES[0]);
   */
  async function expose(gladysDevice) {
    const ctx = { ...createContext(VALUES), command: () => null };
    const endpoints = buildEndpoints(matter, gladysDevice, planDevice(gladysDevice), ctx);
    await aggregator.add(endpoints.root);
    // eslint-disable-next-line no-restricted-syntax
    for (const child of endpoints.children) {
      // eslint-disable-next-line no-await-in-loop
      await endpoints.root.add(child);
    }
    return endpoints;
  }

  /**
   * @description Create the node and its aggregator on the storage of the test, as the bridge does.
   * @returns {Promise} Resolves once the node and its aggregator are created.
   * @example
   * await createNode();
   */
  async function createNode() {
    const { Environment, ServerNode, Endpoint } = matter.main;
    // The node never goes online, but matter.js loads its mDNS service as the node is built: a
    // stand-in keeps the test off the network. Closing a node closes it, so each node gets it again.
    Environment.default.set(MdnsService, mdnsService);
    server = await ServerNode.create({
      id: 'gladys-matter-bridge-test',
      commissioning: { passcode: 20202021, discriminator: 3840 },
      productDescription: { name: 'Gladys', deviceType: matter.endpoints.AggregatorEndpoint.deviceType },
      basicInformation: { vendorName: 'Gladys', vendorId: 0xfff1, productName: 'Gladys', productId: 0x8000 },
    });
    aggregator = new Endpoint(matter.endpoints.AggregatorEndpoint, { id: 'aggregator' });
    await server.add(aggregator);
  }

  before(async () => {
    matter = loadMatter();
    const { Environment, Logger } = matter.main;
    levelAfterLoad = Logger.level;
    // Quieter than the bridge for the test run.
    Environment.default.vars.set('log.level', 'error');

    mdnsService = { limitedToNetInterface: undefined, close: () => {} };

    storagePath = await fse.mkdtemp(path.join(os.tmpdir(), 'gladys-matter-bridge-'));
    Environment.default.vars.set('storage.path', storagePath);
    Environment.default.vars.set('path.root', storagePath);

    await createNode();

    // eslint-disable-next-line no-restricted-syntax
    for (const gladysDevice of DEVICES) {
      // eslint-disable-next-line no-await-in-loop
      built.set(gladysDevice.id, await expose(gladysDevice));
    }
  });

  after(async () => {
    if (server) {
      await server.close();
    }
    if (matter) {
      matter.main.Environment.default.delete(MdnsService, mdnsService);
      matter.main.Environment.default.vars.set('log.level', MATTER_LOG_LEVEL);
    }
    if (storagePath) {
      await fse.remove(storagePath);
    }
  });

  it('should load the matter.js modules', () => {
    expect(matter.main.ServerNode).to.be.a('function');
    expect(matter.devices.OnOffLightDevice).to.be.an('object');
    expect(matter.endpoints.BridgedNodeEndpoint).to.be.an('object');
    expect(matter.behaviors.WindowCoveringServer).to.be.a('function');
  });

  it('should keep only the warnings and errors of matter.js, in the Gladys logs', () => {
    const { Environment, Logger, LogLevel } = matter.main;
    expect(levelAfterLoad).to.equal(LogLevel.WARN);
    Environment.default.vars.set('log.level', MATTER_LOG_LEVEL);
    const warn = sinon.stub(logger, 'warn');
    const error = sinon.stub(logger, 'error');
    try {
      // Setting a variable, as the bridge does for its storage, keeps the level.
      Environment.default.vars.set('storage.path', storagePath);
      expect(Logger.level).to.equal(LogLevel.WARN);
      const matterLogger = Logger.get('CommissioningServer');
      matterLogger.notice('is uncommissioned', { passcode: 20202021 });
      matterLogger.info('info');
      matterLogger.warn('a warning');
      matterLogger.error('an error');
      sinon.assert.calledOnce(warn);
      sinon.assert.calledWithMatch(warn, /^Matter bridge \(matter\.js\): .*a warning/);
      sinon.assert.calledOnce(error);
      sinon.assert.calledWithMatch(error, /^Matter bridge \(matter\.js\): .*an error/);
    } finally {
      sinon.restore();
      Environment.default.vars.set('log.level', 'error');
    }
  });

  it('should offer what the bridge needs to open the commissioning window again', () => {
    expect(AdministratorCommissioning.CommissioningWindowStatus.WindowNotOpen).to.equal(COMMISSIONING_WINDOW_NOT_OPEN);
    const { prototype } = matter.protocol.DeviceCommissioner;
    expect(Object.getOwnPropertyDescriptor(prototype, 'windowStatus').get).to.be.a('function');
    expect(Object.getOwnPropertyDescriptor(prototype, 'isFailsafeArmed').get).to.be.a('function');
    expect(matter.main.CommissioningServer.prototype.enterCommissionableMode).to.be.a('function');
    expect(server.env.has).to.be.a('function');
    expect(server.act).to.be.a('function');
    expect(server.state.commissioning.commissioned).to.equal(false);
    expect(server.lifecycle.online.on).to.be.a('function');
    expect(server.lifecycle.decommissioned.on).to.be.a('function');
    expect(server.lifecycle.isOnline).to.equal(false);
    expect(server.events.commissioning.fabricsChanged.on).to.be.a('function');
    expect(server.env.get(matter.protocol.FabricManager).fabrics).to.deep.equal([]);
  });

  it('should expose every adapter as a valid Matter endpoint', () => {
    expect(Array.from(built.keys())).to.deep.equal(DEVICES.map(({ id }) => id));
    built.forEach((endpoints) => {
      [endpoints.root, ...endpoints.children].forEach((endpoint) => {
        expect(endpoint.lifecycle.isReady).to.equal(true);
      });
    });
  });

  it('should give the bindings the observables the adapters listen to', () => {
    built.forEach(({ functions }) => {
      functions.forEach(({ adapter, roles, endpoint }) => {
        adapter.listeners
          .filter((listener) => roles[listener.role])
          .forEach(({ cluster, attribute }) => {
            const events = endpoint.events[cluster];
            expect(events, `${endpoint.id} ${cluster}`).to.not.equal(undefined);
            expect(events[`${attribute}$Changed`], `${endpoint.id} ${cluster}.${attribute}`).to.have.property('on');
          });
      });
    });
  });

  it('should report the colour transition time the colour lights require', () => {
    const [light] = built.get('color-light').children;
    expect(light.state.colorControl.remainingTime).to.equal(0);
  });

  it('should offer the whites a lamp in mireds can make, and pass its temperature through', () => {
    const [ikea] = built.get('ikea-light').children;
    expect(ikea.state.colorControl).to.include({
      colorTemperatureMireds: 370,
      colorTempPhysicalMinMireds: 250,
      colorTempPhysicalMaxMireds: 454,
    });
  });

  it('should end the movement of a cover that stopped, or that nothing more came from', async () => {
    const shutterDevice = DEVICES.find(({ id }) => id === 'shutter');
    const [shutter] = built.get('shutter').children;
    const { settle } = built.get('shutter').functions[0].adapter;
    const bindings = new Bindings({ event: { emit: () => null } });
    bindings.add(shutterDevice, built.get('shutter'));
    const lift = () => shutter.state.windowCovering.operationalStatus.lift;
    try {
      // A Matter app asks to open the shutter, 40 % closed: matter.js reports it opening.
      await shutter.set({ windowCovering: { targetPositionLiftPercent100ths: 0 } });
      expect(lift()).to.equal(MOVEMENT_STATUS.OPENING);
      // The wall switch stops it on the way, and the shutter reports it.
      await bindings.push({ device_feature: 'shutter-state', last_value: COVER_STATE.STOP });
      expect(lift()).to.equal(MOVEMENT_STATUS.STOPPED);
      expect(shutter.state.windowCovering.targetPositionLiftPercent100ths).to.equal(4000);

      // Asked to go where it already is: the target does not change, the movement ends all the same.
      await shutter.set({ windowCovering: { operationalStatus: { global: 1, lift: 1, tilt: 0 } } });
      expect(lift()).to.equal(MOVEMENT_STATUS.OPENING);
      await bindings.push({ device_feature: 'shutter-position', last_value: 60 });
      expect(lift()).to.equal(MOVEMENT_STATUS.STOPPED);

      // Nothing comes from a shutter stopped on the way: the movement ends once the delay is over.
      await shutter.set({ windowCovering: { targetPositionLiftPercent100ths: 0 } });
      expect(lift()).to.equal(MOVEMENT_STATUS.OPENING);
      await bindings.settleNow(built.get('shutter').functions[0].adapter, shutter, 'shutter-position');
      expect(lift()).to.equal(MOVEMENT_STATUS.STOPPED);
      expect(shutter.state.windowCovering.targetPositionLiftPercent100ths).to.equal(4000);
      expect(settle.toMatter(shutter.state)).to.equal(null);
    } finally {
      bindings.clear();
    }
  });

  it('should override the movements of the real window covering behavior', () => {
    const Base = matter.behaviors.WindowCoveringServer.with('Lift', 'PositionAwareLift');
    expect(Base.prototype.handleMovement).to.be.a('function');
    expect(Base.prototype.handleStopMovement).to.be.a('function');
    const [shutter] = built.get('shutter').children;
    expect(shutter.state.windowCovering.currentPositionLiftPercent100ths).to.equal(4000);
  });

  it('should set the mandatory attributes of the power sources', () => {
    const [sensorRoot] = [built.get('climate').root];
    expect(sensorRoot.state.powerSource).to.include({ batReplacementNeeded: false, batPercentRemaining: 14 });
    const [mainsAlarm] = built.get('mains-alarm').children;
    expect(mainsAlarm.state.powerSource).to.include({ wiredCurrentType: 0 });
  });

  it('should report an air quality level of the extended scale', async () => {
    const [air] = built.get('air').children;
    expect(air.state.airQuality.airQuality).to.equal(AIR_QUALITY.VERY_POOR);
    const bindings = new Bindings({ event: { emit: () => null } });
    bindings.add(
      DEVICES.find(({ id }) => id === 'air'),
      built.get('air'),
    );
    await bindings.push({ device_feature: 'air-pm25', last_value: 300 });
    expect(air.state.airQuality.airQuality).to.equal(AIR_QUALITY.EXTREMELY_POOR);
    bindings.clear();
  });

  it('should not mistake a state the bridge pushes for a Matter command', async () => {
    const [plug] = built.get('plug').children;
    const contexts = [];
    const observer = (value, oldValue, context) => contexts.push(context);
    plug.events.onOff.onOff$Changed.on(observer);
    await plug.set({ onOff: { onOff: true } });
    plug.events.onOff.onOff$Changed.off(observer);
    expect(contexts).to.have.lengthOf(1);
    expect(isRemoteChange(contexts[0])).to.equal(false);
  });

  it('should express the smoke alarm first when smoke and CO are pushed at once', async () => {
    const alarmDevice = DEVICES.find(({ id }) => id === 'alarm');
    const [alarm] = built.get('alarm').children;
    const bindings = new Bindings({ event: { emit: () => null } });
    bindings.add(alarmDevice, built.get('alarm'));
    await Promise.all([
      bindings.push({ device_feature: 'alarm-smoke', last_value: 1 }),
      bindings.push({ device_feature: 'alarm-co', last_value: 1 }),
    ]);
    expect(alarm.state.smokeCoAlarm.expressedState).to.equal(EXPRESSED_STATE.SMOKE_ALARM);
    bindings.clear();
  });

  it('should keep the endpoint numbers of a closed device, and forget those of a deleted one', async () => {
    const climate = DEVICES.find(({ id }) => id === 'climate');
    const numbers = endpointNumbers(built.get('climate'));
    expect(Object.keys(numbers)).to.have.lengthOf(4);

    // A device taken off the bridge is closed: it leaves the aggregator, and matter.js keeps its
    // numbers for the day it returns.
    await built.get('climate').root.close();
    expect(Array.from(aggregator.parts).map(({ id }) => id)).to.not.include('climate');
    const returned = await expose(climate);
    expect(Array.from(aggregator.parts).map(({ id }) => id)).to.include('climate');
    expect(endpointNumbers(returned)).to.deep.equal(numbers);

    // A device deleted from Gladys is deleted: matter.js forgets its numbers.
    await returned.root.delete();
    const recreated = await expose(climate);
    Object.entries(endpointNumbers(recreated)).forEach(([id, number]) => {
      expect(number, id).to.not.equal(numbers[id]);
    });
    built.set('climate', recreated);
  });

  it('should erase the stored endpoints of a closed device, so that their numbers are not given back', async () => {
    const lux = DEVICES.find(({ id }) => id === 'lux');
    const numbers = endpointNumbers(built.get('lux'));
    await built.get('lux').root.close();
    // The way the bridge erases a device taken off the bridge, then deleted from Gladys.
    await MatterBridge.prototype.eraseStoredDevice.call({ matter, server, aggregator }, 'lux');
    const recreated = await expose(lux);
    Object.entries(endpointNumbers(recreated)).forEach(([id, number]) => {
      expect(number, id).to.not.equal(numbers[id]);
    });
    built.set('lux', recreated);
  });

  // Runs last: it restarts the node.
  it('should erase after a restart the stored endpoints of the devices that left Gladys, and only those', async () => {
    const door = DEVICES.find(({ id }) => id === 'door');
    const leak = DEVICES.find(({ id }) => id === 'leak');
    const doorNumbers = endpointNumbers(built.get('door'));
    const leakNumbers = endpointNumbers(built.get('leak'));
    // The door is taken off the bridge, then Gladys restarts: the node closes with every endpoint.
    await built.get('door').root.close();
    await server.close();
    await createNode();
    const bridge = Object.assign(Object.create(MatterBridge.prototype), { matter, server, aggregator });
    // Nothing is on the new node yet: the storage still holds every device, the closed door too.
    const stored = bridge.storedDeviceIds();
    DEVICES.forEach(({ id }) => expect(stored.has(id), id).to.equal(true));
    expect(Array.from(stored).some((id) => id.includes('.'))).to.equal(false);

    // The leak sensor was deleted from Gladys while the bridge was stopped.
    await bridge.pruneStoredDevices(DEVICES.filter(({ id }) => id !== 'leak'));
    expect(bridge.storedDeviceIds().has('leak')).to.equal(false);
    expect(bridge.storedDeviceIds().has('door')).to.equal(true);

    // The door still in Gladys gets its numbers back, a new device under the leak selector does not.
    expect(endpointNumbers(await expose(door))).to.deep.equal(doorNumbers);
    Object.entries(endpointNumbers(await expose(leak))).forEach(([id, number]) => {
      expect(number, id).to.not.equal(leakNumbers[id]);
    });
  });
});

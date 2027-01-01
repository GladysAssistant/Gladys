// Fake matter.js modules, recording what the bridge builds instead of running a Matter node.

/**
 * @description Create an observable like the matter.js ones.
 * @returns {object} Observable with on, off and emit.
 * @example
 * const observable = createObservable();
 */
function createObservable() {
  const handlers = new Set();
  return {
    handlers,
    on: (handler) => handlers.add(handler),
    off: (handler) => handlers.delete(handler),
    emit: (...args) => handlers.forEach((handler) => handler(...args)),
  };
}

/**
 * @description Create a fake endpoint or device type, recording the behaviors it is extended with.
 * @param {string} name - Type name.
 * @param {Array} [behaviors] - Behaviors already added.
 * @returns {object} Fake type.
 * @example
 * const type = createType('OnOffLightDevice');
 */
function createType(name, behaviors = []) {
  return {
    name,
    behaviors,
    deviceType: `${name}-device-type`,
    with: (...more) => createType(name, [...behaviors, ...more]),
  };
}

/**
 * @description Create a fake behavior class, recording its features and enabled elements.
 * @param {string} name - Behavior name.
 * @returns {Function} Fake behavior class.
 * @example
 * const Server = createBehavior('OnOffServer');
 */
function createBehavior(name) {
  const make = (features, enabled) => {
    class FakeBehavior {
      constructor() {
        // Like matter.js, a movement is reported before handleMovement is called.
        this.state = { operationalStatus: { global: 1, lift: 1, tilt: 0 } };
      }

      handleStopMovement() {
        this.stopped = true;
        return 'super-stop';
      }
    }
    FakeBehavior.behaviorName = name;
    FakeBehavior.features = features;
    FakeBehavior.enabled = enabled;
    FakeBehavior.with = (...more) => make([...features, ...more], enabled);
    FakeBehavior.enable = (flags) => make(features, flags);
    return FakeBehavior;
  };
  return make([], null);
}

let nextNumber = 2;
// Like the storage of matter.js: the numbers of the endpoints that were closed, by endpoint id. An
// endpoint created under the id of a closed one takes its number back; a deleted endpoint leaves
// nothing behind.
let closedNumbers = new Map();
// Like the storage of matter.js: the bridged devices it keeps a store for under the aggregator, by
// endpoint id. A device closed, on its own or with the node, stays there until it is deleted or erased.
let storedDevices = new Set();

/**
 * @description Fake matter.js Endpoint: keeps its state, exposes $Changed observables for each
 * attribute it was created with, and records its children.
 * @param {object} type - Fake endpoint type.
 * @param {object} options - Endpoint options: id, number and states.
 * @example
 * const endpoint = new FakeEndpoint(type, { id: 'light', onOff: { onOff: true } });
 */
function FakeEndpoint(type, options) {
  const { id, number, ...state } = options;
  this.type = type;
  this.options = options;
  this.id = id;
  if (number !== undefined) {
    this.number = number;
  } else if (closedNumbers.has(id)) {
    this.number = closedNumbers.get(id);
  } else {
    this.number = nextNumber;
    nextNumber += 1;
  }
  closedNumbers.delete(id);
  this.state = JSON.parse(JSON.stringify(state));
  this.children = [];
  this.deleted = false;
  this.closed = false;
  this.events = {};
  Object.entries(state).forEach(([cluster, attributes]) => {
    this.events[cluster] = {};
    Object.keys(attributes).forEach((attribute) => {
      this.events[cluster][`${attribute}$Changed`] = createObservable();
    });
  });
}

// Like matter.js, a change the bridge makes itself is notified with a local context, which has no
// fabric.
const LOCAL_CONTEXT = {};

FakeEndpoint.prototype.set = async function set(patch) {
  Object.entries(patch).forEach(([cluster, attributes]) => {
    const before = this.state[cluster] || {};
    this.state[cluster] = { ...before, ...attributes };
    Object.entries(attributes).forEach(([attribute, value]) => {
      const observable = this.events[cluster] && this.events[cluster][`${attribute}$Changed`];
      if (observable) {
        observable.emit(value, before[attribute], LOCAL_CONTEXT);
      }
    });
  });
};

FakeEndpoint.prototype.add = async function add(child) {
  this.children.push(child);
};

FakeEndpoint.prototype.close = async function close() {
  [this, ...this.children].forEach(({ id, number }) => closedNumbers.set(id, number));
  storedDevices.add(this.id);
  this.closed = true;
};

FakeEndpoint.prototype.delete = async function deleteEndpoint() {
  storedDevices.delete(this.id);
  this.deleted = true;
};

/**
 * @description Create a fake set of matter.js modules.
 * @returns {object} The fake modules, plus the fake server node and the recorded variables.
 * @example
 * const matter = createMatter();
 */
function createMatter() {
  // A new set of modules starts from an empty storage.
  closedNumbers = new Map();
  storedDevices = new Set();
  const vars = new Map();
  // Like the DeviceCommissioner of matter.js: the commissioning window the node opened.
  class DeviceCommissioner {}
  class FabricManager {}
  const commissioner = { windowStatus: 1, isFailsafeArmed: false };
  const fabricManager = { fabrics: [] };
  // Like the storage of matter.js: erasing the store of an endpoint erases those of its children,
  // and the numbers they held.
  class ServerNodeStore {}
  const nodeStore = {
    erased: [],
    endpointStores: {
      // Like matter.js, a device it keeps no store for is left alone.
      eraseStoreForEndpoint: async (endpoint) => {
        if (!storedDevices.has(endpoint.id)) {
          return;
        }
        storedDevices.delete(endpoint.id);
        nodeStore.erased.push({ id: endpoint.id, owner: endpoint.owner && endpoint.owner.id });
        Array.from(closedNumbers.keys())
          .filter((id) => id === endpoint.id || id.startsWith(`${endpoint.id}-`))
          .forEach((id) => closedNumbers.delete(id));
      },
      // The store of the aggregator, with the stores of the devices on it or closed, and those of
      // their children below them.
      storeForEndpoint: (endpoint) => ({
        path: endpoint.id,
        visit: (fn) => {
          const ids = new Set([
            ...storedDevices,
            ...endpoint.children.filter(({ deleted, closed }) => !deleted && !closed).map(({ id }) => id),
          ]);
          fn({ path: endpoint.id });
          ids.forEach((id) => {
            fn({ path: `${endpoint.id}.${id}` });
            fn({ path: `${endpoint.id}.${id}.${id}-part-1` });
          });
        },
      }),
    },
  };
  const services = new Map([
    [DeviceCommissioner, commissioner],
    [FabricManager, fabricManager],
    [ServerNodeStore, nodeStore],
  ]);
  const server = {
    commissioner,
    fabricManager,
    nodeStore,
    lifecycle: { isOnline: true, online: createObservable(), decommissioned: createObservable() },
    events: { commissioning: { fabricsChanged: createObservable() } },
    env: { has: (type) => services.has(type), get: (type) => services.get(type), services },
    agent: { commissioning: { enterCommissionableMode: async () => {} } },
    act: async (action) => action(server.agent),
    added: [],
    started: false,
    closed: false,
    state: {
      commissioning: {
        commissioned: true,
        pairingCodes: { qrPairingCode: 'MT:QR', manualPairingCode: '12345678901' },
      },
      operationalCredentials: {
        fabrics: [{ fabricIndex: 1, label: 'Apple Home', vendorId: 4937, rootPublicKey: 'secret' }],
      },
    },
    add: async (endpoint) => server.added.push(endpoint),
    start: async () => {
      server.started = true;
    },
    // Closing the node closes the devices on it: their stores stay.
    close: async () => {
      server.added.forEach((aggregator) =>
        (aggregator.children || []).filter(({ deleted }) => !deleted).forEach(({ id }) => storedDevices.add(id)),
      );
      server.closed = true;
    },
  };

  const deviceNames = [
    'OnOffLightDevice',
    'DimmableLightDevice',
    'ColorTemperatureLightDevice',
    'ExtendedColorLightDevice',
    'OnOffPlugInUnitDevice',
    'WindowCoveringDevice',
    'ContactSensorDevice',
    'OccupancySensorDevice',
    'TemperatureSensorDevice',
    'HumiditySensorDevice',
    'LightSensorDevice',
    'PressureSensorDevice',
    'WaterLeakDetectorDevice',
    'SmokeCoAlarmDevice',
    'AirQualitySensorDevice',
  ];
  const behaviorNames = [
    'BridgedDeviceBasicInformationServer',
    'ColorControlServer',
    'WindowCoveringServer',
    'OccupancySensingServer',
    'SmokeCoAlarmServer',
    'PowerSourceServer',
    'CarbonDioxideConcentrationMeasurementServer',
    'AirQualityServer',
    'Pm25ConcentrationMeasurementServer',
    'Pm10ConcentrationMeasurementServer',
  ];

  const devices = {};
  deviceNames.forEach((name) => {
    devices[name] = createType(name);
  });
  const behaviors = {};
  behaviorNames.forEach((name) => {
    behaviors[name] = createBehavior(name);
  });

  // Thrown by matter.js when the port of the node is already in use.
  class AddressInUseError extends Error {}

  return {
    vars,
    server,
    main: {
      AddressInUseError,
      ServerNodeStore,
      Environment: { default: { vars: { set: (key, value) => vars.set(key, value) } } },
      ServerNode: { create: async (options) => Object.assign(server, { options }) },
      Endpoint: FakeEndpoint,
    },
    devices,
    endpoints: {
      AggregatorEndpoint: createType('AggregatorEndpoint'),
      BridgedNodeEndpoint: createType('BridgedNodeEndpoint'),
    },
    behaviors,
    protocol: { DeviceCommissioner, FabricManager },
  };
}

/**
 * @description Create a Gladys feature.
 * @param {string} selector - Feature selector.
 * @param {string} category - Feature category.
 * @param {string} type - Feature type.
 * @param {object} [extra] - Other properties.
 * @returns {object} The feature.
 * @example
 * feature('light-binary', 'light', 'binary');
 */
function feature(selector, category, type, extra = {}) {
  return { selector, category, type, min: 0, max: 100, ...extra };
}

/**
 * @description Build context reading values from a map and recording commands.
 * @param {object} [values] - Last values by feature selector.
 * @returns {object} Context with read, command and moved, and the recorded commands and moves.
 * @example
 * const ctx = createContext({ 'light-binary': 1 });
 */
function createContext(values = {}) {
  const commands = [];
  const moves = [];
  return {
    commands,
    moves,
    read: (f) => (f.selector in values ? values[f.selector] : null),
    command: (f, value) => commands.push([f.selector, value]),
    moved: (f) => moves.push(f.selector),
  };
}

module.exports = {
  FakeEndpoint,
  createMatter,
  createObservable,
  feature,
  createContext,
};

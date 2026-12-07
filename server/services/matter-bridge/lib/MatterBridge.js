const fse = require('fs-extra');

const logger = require('../../../utils/logger');
const { EVENTS } = require('../../../utils/constants');
const { BadParameters, ConflictError } = require('../../../utils/coreErrors');
const { eventFunctionWrapper } = require('../../../utils/functionsWrapper');
const {
  VARIABLES,
  EXPOSURE_MODES,
  ERROR_CODES,
  NODE_ID,
  COMMISSIONING_CHECK_INTERVAL_MS,
  COMMISSIONING_WINDOW_NOT_OPEN,
  COMMISSIONING_REOPEN_MIN_INTERVAL_MS,
  BACKUP_AFTER_PAIRING_DELAY_MS,
  MATTER_BRIDGE_PORT,
  AGGREGATOR_ID,
  VENDOR_ID,
  PRODUCT_ID,
} = require('./constants');
const { getStoragePath, getPort, getPairingConfig, softwareVersionOf, uniqueIdOf } = require('./config');
const { readExposure, isExposed } = require('./exposure');
const { planDevice, planSignature } = require('./planDevice');
const { buildEndpoints, endpointId, endpointNumbers, truncate } = require('./buildEndpoints');
const { Bindings } = require('./Bindings');
const { isStorageEmpty, createBackup, restoreBackup } = require('./backup');
const { checkIpv6 } = require('../../../utils/checkIpv6');

/**
 * @description Matter bridge exposing Gladys devices to Matter ecosystems (Apple Home, Google Home,
 * Alexa, SmartThings, Home Assistant...).
 * @param {object} gladys - Gladys instance.
 * @param {string} serviceId - Service id.
 * @param {Function} loadMatter - Loads the matter.js modules: { main, devices, endpoints, behaviors }.
 * They are only loaded when the bridge starts, so a Gladys whose bridge is off never loads them.
 * @example
 * const bridge = new MatterBridge(gladys, serviceId, loadMatter);
 */
function MatterBridge(gladys, serviceId, loadMatter) {
  this.gladys = gladys;
  this.serviceId = serviceId;
  this.loadMatter = loadMatter;
  this.matter = null;
  this.server = null;
  this.aggregator = null;
  // True once the node is online: the node exists before, while it is being built.
  this.online = false;
  this.lastError = null;
  this.lastErrorCode = null;
  // Detaches the observers of the node, and stops the check of its commissioning window.
  this.unwatchNode = null;
  // When the bridge last opened the commissioning window itself.
  this.windowReopenedAt = null;
  // Device id -> { selector, name, signature, built }
  this.devices = new Map();
  // Device id -> endpoint numbers of a device being rebuilt, until it is on the bridge again: a
  // rebuild that fails must not cost the device the numbers the ecosystems know it by.
  this.reservedNumbers = new Map();
  this.bindings = new Bindings(gladys);
  // Device changes are applied one at a time: two of them on the same device must not interleave.
  this.queue = Promise.resolve();

  this.onTriggerCheck = eventFunctionWrapper((event) =>
    event.type === EVENTS.DEVICE.NEW_STATE ? this.bindings.push(event) : null,
  );
  this.onDeviceChange = eventFunctionWrapper((device) => this.enqueue(() => this.syncDevice(device)));
  this.onDeviceDelete = eventFunctionWrapper((device) =>
    this.enqueue(() => this.forgetDevice(device.id, device.selector)),
  );
}

/**
 * @description Run a change of the bridge after the ones already queued.
 * @param {Function} task - Async change.
 * @returns {Promise} Resolves once the change is done. A failing change is logged and does not
 * block the next ones.
 * @example
 * await bridge.enqueue(() => bridge.syncAll());
 */
MatterBridge.prototype.enqueue = function enqueue(task) {
  const run = async () => {
    try {
      await task();
    } catch (e) {
      logger.error(`Matter bridge: ${e.message}`);
    }
  };
  // eslint-disable-next-line promise/prefer-await-to-then
  this.queue = this.queue.then(run);
  return this.queue;
};

/**
 * @description Tell if the bridge holds the standard Matter port, the one the Matterbridge
 * container needs too: it is turned on and was not moved to another port.
 * @returns {Promise<boolean>} True when the Matterbridge integration must not start.
 * @example
 * await bridge.holdsMatterPort();
 */
MatterBridge.prototype.holdsMatterPort = async function holdsMatterPort() {
  if (getPort() !== MATTER_BRIDGE_PORT) {
    return false;
  }
  return this.isEnabled();
};

/**
 * @description Tell if the user turned the bridge on.
 * @returns {Promise<boolean>} True when enabled.
 * @example
 * await bridge.isEnabled();
 */
MatterBridge.prototype.isEnabled = async function isEnabled() {
  return (await this.gladys.variable.getValue(VARIABLES.ENABLED, this.serviceId)) === 'true';
};

/**
 * @description Tell if the Matterbridge integration is enabled while the bridge uses the standard
 * Matter port. Its container runs on the host network and listens on that port: both cannot run.
 * @returns {Promise<boolean>} True when the Matterbridge integration is enabled and in the way.
 * @example
 * await bridge.isMatterbridgeEnabled();
 */
MatterBridge.prototype.isMatterbridgeEnabled = async function isMatterbridgeEnabled() {
  // Moved to another port, the bridge no longer competes with the Matterbridge container.
  if (getPort() !== MATTER_BRIDGE_PORT) {
    return false;
  }
  const matterbridge = this.gladys.service.getService('matterbridge');
  if (!matterbridge || !matterbridge.device) {
    return false;
  }
  return matterbridge.device.isEnabled();
};

/**
 * @description Tell if an error comes from a port another program already listens on. The
 * matter.js library throws an AddressInUseError, possibly as the cause of the error it reports.
 * @param {Error} error - Error thrown while starting the node.
 * @returns {boolean} True when the Matter port is already in use.
 * @example
 * bridge.isPortInUse(error);
 */
MatterBridge.prototype.isPortInUse = function isPortInUse(error) {
  // matter.js may have failed to load: then it threw nothing of its own.
  const AddressInUseError = this.matter && this.matter.main.AddressInUseError;
  let current = error;
  while (current) {
    if ((AddressInUseError && current instanceof AddressInUseError) || current.code === 'EADDRINUSE') {
      return true;
    }
    current = current.cause;
  }
  return false;
};

/**
 * @description Remember why the bridge is not running, for its status.
 * @param {string} message - Error message.
 * @param {string} [code] - One of ERROR_CODES, when the settings page can explain the error.
 * @example
 * bridge.setError('port in use', ERROR_CODES.PORT_IN_USE);
 */
MatterBridge.prototype.setError = function setError(message, code = null) {
  this.lastError = message;
  this.lastErrorCode = code;
};

/**
 * @description Start the bridge when it is enabled. Starts, stops and resets go through the queue of
 * device changes: two enables in a row cannot create two Matter nodes, and a change queued before
 * a stop never runs against a closed node or the one of a reset.
 * @returns {Promise} Resolves once the bridge is online, or not started.
 * @example
 * await bridge.start();
 */
MatterBridge.prototype.start = function start() {
  return this.enqueue(() => this.startNow());
};

/**
 * @description Start the bridge when it is enabled, at once: only to be called from a queued
 * change. A bridge that cannot start (no IPv6, port in use, Matterbridge integration enabled)
 * leaves Gladys running and reports the error in its status: it is not started, and is tried
 * again on the next start.
 * @returns {Promise} Resolves once the bridge is online, or not started.
 * @example
 * await bridge.enqueue(() => bridge.startNow());
 */
MatterBridge.prototype.startNow = async function startNow() {
  if (!(await this.isEnabled())) {
    logger.info('Matter bridge: not enabled');
    return;
  }
  if (this.server) {
    return;
  }
  if (await this.isMatterbridgeEnabled()) {
    this.setError(
      `The Matterbridge integration is enabled and uses port ${MATTER_BRIDGE_PORT}`,
      ERROR_CODES.MATTERBRIDGE_ENABLED,
    );
    logger.warn(`Matter bridge: not started: ${this.lastError}`);
    return;
  }
  try {
    this.matter = this.matter || this.loadMatter();
    await this.startNode();
    this.online = true;
    this.setError(null);
    logger.info(`Matter bridge: online on port ${getPort()}, ${this.devices.size} device(s) exposed`);
  } catch (e) {
    if (this.isPortInUse(e)) {
      this.setError(`Port ${getPort()} is already in use by another program`, ERROR_CODES.PORT_IN_USE);
    } else {
      this.setError(e.message);
    }
    logger.error(`Matter bridge: unable to start: ${e.message}`);
    await this.stopNow();
  }
};

/**
 * @description Create the Matter node, add the exposed devices and bring it online.
 * @returns {Promise} Resolves once the node is online.
 * @example
 * await bridge.startNode();
 */
MatterBridge.prototype.startNode = async function startNode() {
  const { Environment, ServerNode, Endpoint } = this.matter.main;
  const { AggregatorEndpoint } = this.matter.endpoints;

  const storagePath = getStoragePath(this.gladys);
  await this.restoreIfEmpty(storagePath);
  // This copy of matter.js belongs to this service only, so its default environment is not shared
  // with the Matter controller of the `matter` service.
  Environment.default.vars.set('storage.path', storagePath);
  Environment.default.vars.set('path.root', storagePath);

  const { passcode, discriminator, serialNumber } = await getPairingConfig(this.gladys, this.serviceId);

  this.server = await ServerNode.create({
    id: NODE_ID,
    network: { port: getPort() },
    commissioning: { passcode, discriminator },
    productDescription: { name: 'Gladys', deviceType: AggregatorEndpoint.deviceType },
    basicInformation: {
      vendorName: 'Gladys Assistant',
      vendorId: VENDOR_ID,
      productName: 'Gladys Bridge',
      productLabel: 'Gladys Bridge',
      productId: PRODUCT_ID,
      nodeLabel: 'Gladys',
      hardwareVersion: 1,
      hardwareVersionString: '1',
      ...softwareVersionOf(this.gladys.system && this.gladys.system.gladysVersion),
      serialNumber,
      uniqueId: uniqueIdOf(serialNumber),
    },
  });
  this.aggregator = new Endpoint(AggregatorEndpoint, { id: AGGREGATOR_ID });
  await this.server.add(this.aggregator);

  await this.syncAll();

  this.gladys.event.on(EVENTS.TRIGGERS.CHECK, this.onTriggerCheck);
  this.gladys.event.on(EVENTS.DEVICE.CREATE, this.onDeviceChange);
  this.gladys.event.on(EVENTS.DEVICE.UPDATE, this.onDeviceChange);
  this.gladys.event.on(EVENTS.DEVICE.DELETE, this.onDeviceDelete);

  await this.server.start();
  this.watchNode(this.server);
};

/**
 * @description Put the last backup back when the storage folder is empty: Gladys was restored
 * from a backup on a new machine, and its database brought the pairing code back but not the
 * pairings. The ecosystems then find the bridge they paired, and nothing has to be paired again.
 * @param {string} storagePath - Storage folder of the bridge.
 * @returns {Promise} Resolves once the folder is ready.
 * @example
 * await bridge.restoreIfEmpty(storagePath);
 */
MatterBridge.prototype.restoreIfEmpty = async function restoreIfEmpty(storagePath) {
  if (await isStorageEmpty(storagePath)) {
    const backup = await this.gladys.variable.getValue(VARIABLES.BACKUP, this.serviceId);
    if (backup) {
      logger.info('Matter bridge: empty storage, restoring the pairings from the last backup');
      await restoreBackup(storagePath, backup);
    }
  }
  await fse.ensureDir(storagePath);
};

/**
 * @description Follow the node once it is online: check its commissioning window every hour, back
 * the pairings up when an ecosystem is added or removed, and rebuild the devices after matter.js
 * factory-reset the node, which it does on its own when the last ecosystem removes the bridge.
 * @param {object} server - The matter.js ServerNode.
 * @example
 * bridge.watchNode(server);
 */
MatterBridge.prototype.watchNode = function watchNode(server) {
  const { lifecycle } = server;
  const { fabricsChanged } = server.events.commissioning;
  let erased = false;
  let backupTimer = null;
  const onDecommissioned = () => {
    erased = true;
    // The pairings of the last backup are gone with the last ecosystem: restoring them would bring
    // back a bridge no ecosystem knows, whose pairing code the page would no longer show.
    this.enqueue(() => this.gladys.variable.destroy(VARIABLES.BACKUP, this.serviceId));
  };
  const onFabricsChanged = () => {
    clearTimeout(backupTimer);
    backupTimer = setTimeout(async () => {
      try {
        await this.backup();
      } catch (e) {
        logger.warn(`Matter bridge: unable to back up the pairings: ${e.message}`);
      }
    }, BACKUP_AFTER_PAIRING_DELAY_MS);
  };
  // A factory reset takes the node offline, erases its storage, resets its endpoints to the
  // state they were built with and brings it online again: the bindings, their observers and the
  // states would be those of before. Every device is rebuilt from the current Gladys states.
  const onOnline = () => {
    if (erased && this.server === server) {
      erased = false;
      this.enqueue(() => this.rebuildAll(server));
    }
  };
  lifecycle.decommissioned.on(onDecommissioned);
  lifecycle.online.on(onOnline);
  fabricsChanged.on(onFabricsChanged);
  const timer = setInterval(() => this.ensureCommissionable(), COMMISSIONING_CHECK_INTERVAL_MS);
  this.unwatchNode = () => {
    lifecycle.decommissioned.off(onDecommissioned);
    lifecycle.online.off(onOnline);
    fabricsChanged.off(onFabricsChanged);
    clearInterval(timer);
    clearTimeout(backupTimer);
  };
};

/**
 * @description Rebuild every exposed device, after a factory reset of the node: only to be called
 * from a queued change.
 * @param {object} server - The node that was reset.
 * @returns {Promise} Resolves once the devices are rebuilt.
 * @example
 * await bridge.enqueue(() => bridge.rebuildAll(server));
 */
MatterBridge.prototype.rebuildAll = async function rebuildAll(server) {
  if (this.server !== server) {
    return;
  }
  logger.info('Matter bridge: removed from its last ecosystem and reset, its devices are rebuilt');
  // No ecosystem knows the endpoints any more: their numbers do not have to be kept, and the reset
  // erased the closed ones.
  this.reservedNumbers.clear();
  // eslint-disable-next-line no-restricted-syntax
  for (const deviceId of Array.from(this.devices.keys())) {
    // eslint-disable-next-line no-await-in-loop
    await this.removeDevice(deviceId, { forget: true });
  }
  await this.syncAll();
};

/**
 * @description Open the commissioning window again when the bridge waits for its first pairing
 * and the window is closed: matter.js closes it 48 hours after the node went online, or after too
 * many failed pairing attempts, and the pairing code the page shows would no longer work.
 * @returns {Promise} Resolves once the window is open, or nothing had to be done.
 * @example
 * await bridge.ensureCommissionable();
 */
MatterBridge.prototype.ensureCommissionable = async function ensureCommissionable() {
  const { server } = this;
  if (!this.online || !server) {
    return;
  }
  // Called from a timer as well: nothing here may reject, the node may be closing meanwhile.
  try {
    // Offline while matter.js factory-resets it: it opens the window itself once online again.
    if (!server.lifecycle.isOnline || server.state.commissioning.commissioned) {
      return;
    }
    const { DeviceCommissioner, FabricManager } = this.matter.protocol;
    // Right after a pairing, the node holds its first fabric a moment before it reads as
    // commissioned: its window is closed then, and must stay so.
    if (server.env.has(FabricManager) && server.env.get(FabricManager).fabrics.length > 0) {
      return;
    }
    if (server.env.has(DeviceCommissioner)) {
      const commissioner = server.env.get(DeviceCommissioner);
      if (commissioner.windowStatus !== COMMISSIONING_WINDOW_NOT_OPEN || commissioner.isFailsafeArmed) {
        return;
      }
    }
    if (this.windowReopenedAt !== null && Date.now() - this.windowReopenedAt < COMMISSIONING_REOPEN_MIN_INTERVAL_MS) {
      return;
    }
    this.windowReopenedAt = Date.now();
    await server.act((agent) => agent.commissioning.enterCommissionableMode());
    logger.info('Matter bridge: commissioning window opened again');
  } catch (e) {
    logger.warn(`Matter bridge: unable to open the commissioning window again: ${e.message}`);
  }
};

/**
 * @description Take the bridge offline, once the changes already queued are done. Pairings are
 * kept: the next start exposes the same bridge.
 * @returns {Promise} Resolves once the node is closed.
 * @example
 * await bridge.stop();
 */
MatterBridge.prototype.stop = function stop() {
  return this.enqueue(() => this.stopNow());
};

/**
 * @description Take the bridge offline at once: only to be called from a queued change.
 * @returns {Promise} Resolves once the node is closed.
 * @example
 * await bridge.enqueue(() => bridge.stopNow());
 */
MatterBridge.prototype.stopNow = async function stopNow() {
  if (this.unwatchNode) {
    this.unwatchNode();
    this.unwatchNode = null;
  }
  this.gladys.event.removeListener(EVENTS.TRIGGERS.CHECK, this.onTriggerCheck);
  this.gladys.event.removeListener(EVENTS.DEVICE.CREATE, this.onDeviceChange);
  this.gladys.event.removeListener(EVENTS.DEVICE.UPDATE, this.onDeviceChange);
  this.gladys.event.removeListener(EVENTS.DEVICE.DELETE, this.onDeviceDelete);
  this.bindings.clear();
  // Closing the node closes the endpoints of every exposed device: they stay in the storage with
  // their numbers, and the next start erases those of the devices that left Gladys meanwhile.
  this.devices.clear();
  // A new node starts with an open commissioning window, without the delay of the previous one.
  this.windowReopenedAt = null;
  const { server } = this;
  this.online = false;
  this.server = null;
  this.aggregator = null;
  if (server) {
    try {
      await server.close();
    } catch (e) {
      logger.warn(`Matter bridge: error while closing: ${e.message}`);
    }
  }
};

/**
 * @description Forget every pairing: the bridge comes back with a new pairing code, and every
 * ecosystem has to add it again. A reset that fails is reported in the status of the bridge.
 * @returns {Promise} Resolves once the bridge is restarted.
 * @example
 * await bridge.reset();
 */
MatterBridge.prototype.reset = function reset() {
  return this.enqueue(async () => {
    await this.stopNow();
    try {
      // The backup first: an empty storage next to a backup would bring the old pairings back.
      await this.gladys.variable.destroy(VARIABLES.BACKUP, this.serviceId);
      await fse.remove(getStoragePath(this.gladys));
      this.reservedNumbers.clear();
      await this.gladys.variable.destroy(VARIABLES.PASSCODE, this.serviceId);
      await this.gladys.variable.destroy(VARIABLES.DISCRIMINATOR, this.serviceId);
    } catch (e) {
      // The bridge is left stopped: the settings page keeps offering the reset, to try it again.
      this.setError(`Unable to reset: ${e.message}`);
      logger.error(`Matter bridge: unable to reset: ${e.message}`);
      return;
    }
    await this.startNow();
  });
};

/**
 * @description Back the storage folder up into a variable, so that the pairings are part of the
 * Gladys backups. The bridge keeps running meanwhile: ecosystems keep reaching the devices. A
 * bridge that is not running, not paired with any ecosystem or in the middle of a pairing has
 * nothing worth saving yet and is left alone.
 * @returns {Promise} Resolves once the backup is saved.
 * @throws {Error} When the backup could not be made; the bridge keeps running.
 * @example
 * await bridge.backup();
 */
MatterBridge.prototype.backup = async function backup() {
  let failure = null;
  await this.enqueue(async () => {
    try {
      await this.backupNow();
    } catch (e) {
      failure = e;
      throw e;
    }
  });
  if (failure) {
    throw failure;
  }
};

/**
 * @description Back the storage folder up at once: only to be called from a queued change.
 * @returns {Promise} Resolves once the backup is saved.
 * @example
 * await bridge.enqueue(() => bridge.backupNow());
 */
MatterBridge.prototype.backupNow = async function backupNow() {
  if (!this.online || !this.server.state.commissioning.commissioned || this.isPairing()) {
    logger.debug('Matter bridge: not running, not paired or pairing, nothing to back up');
    return;
  }
  const content = await createBackup(getStoragePath(this.gladys));
  await this.gladys.variable.setValue(VARIABLES.BACKUP, content, this.serviceId);
  logger.info(`Matter bridge: pairings backed up (${content.length} bytes)`);
};

/**
 * @description Tell if an ecosystem is pairing the bridge: its fail-safe is armed until the pairing
 * is complete or given up, and the storage only holds part of the pairing until then.
 * @returns {boolean} True while a pairing is in progress.
 * @example
 * bridge.isPairing();
 */
MatterBridge.prototype.isPairing = function isPairing() {
  const { DeviceCommissioner } = this.matter.protocol;
  const { env } = this.server;
  return env.has(DeviceCommissioner) && env.get(DeviceCommissioner).isFailsafeArmed;
};

/**
 * @description Read the last value of a feature from memory.
 * @param {object} feature - Gladys feature.
 * @returns {number|null} The last value, null when unknown.
 * @example
 * bridge.readValue(feature);
 */
MatterBridge.prototype.readValue = function readValue(feature) {
  const state = this.gladys.stateManager.get('deviceFeature', feature.selector);
  return state ? state.last_value : null;
};

/**
 * @description Bring the bridge in line with the exposed devices: add the missing ones, rebuild
 * the changed ones, remove the others. A device that is no longer exposed keeps its endpoint
 * numbers for the day it is exposed again, one that left Gladys does not: its stored endpoints are
 * erased too.
 * @returns {Promise} Resolves once the bridge is in sync.
 * @example
 * await bridge.syncAll();
 */
MatterBridge.prototype.syncAll = async function syncAll() {
  const devices = await this.gladys.device.get();
  const exposure = await readExposure(this.gladys, this.serviceId);
  const inGladys = new Set(devices.map(({ id }) => id));
  const kept = new Set();

  // eslint-disable-next-line no-restricted-syntax
  for (const device of devices) {
    if (isExposed(device, exposure)) {
      try {
        // eslint-disable-next-line no-await-in-loop
        if (await this.upsertDevice(device)) {
          kept.add(device.id);
        }
      } catch (e) {
        // One device failing must not stop the others, nor the removal of the excluded ones.
        logger.error(`Matter bridge: device ${device.selector} could not be synchronized: ${e.message}`);
        if (this.devices.has(device.id)) {
          kept.add(device.id);
        }
      }
    }
  }

  // Every device the bridge holds or keeps numbers for: those that left Gladys are forgotten.
  const known = new Set([...this.devices.keys(), ...this.reservedNumbers.keys()]);
  // eslint-disable-next-line no-restricted-syntax
  for (const deviceId of known) {
    if (!inGladys.has(deviceId)) {
      // eslint-disable-next-line no-await-in-loop
      await this.forgetDevice(deviceId);
    } else if (!kept.has(deviceId)) {
      // eslint-disable-next-line no-await-in-loop
      await this.removeDevice(deviceId);
    }
  }
  await this.pruneStoredDevices(devices);
};

/**
 * @description List the devices whose endpoints the storage of matter.js keeps under the
 * aggregator, on the bridge or closed, by endpoint id.
 * @returns {Set<string>} Endpoint ids of the stored devices.
 * @example
 * bridge.storedDeviceIds(); // Set { 'kitchen-light', 'salon-sensor' }
 */
MatterBridge.prototype.storedDeviceIds = function storedDeviceIds() {
  const { ServerNodeStore } = this.matter.main;
  const store = this.server.env.get(ServerNodeStore).endpointStores.storeForEndpoint(this.aggregator);
  // The store of a part is "<aggregator path>.<id>", and those of its children are below it.
  const prefix = `${store.path}.`;
  const ids = new Set();
  store.visit(({ path }) => {
    if (path.startsWith(prefix) && !path.includes('.', prefix.length)) {
      ids.add(path.slice(prefix.length));
    }
  });
  return ids;
};

/**
 * @description Erase from the storage of matter.js the endpoints of the devices that are no longer
 * in Gladys: deleted while the bridge was stopped, deleted after a restart once taken off the
 * bridge, or whose erase failed before. A device still in Gladys keeps its stored endpoints, exposed
 * or not, so that it gets its numbers back. Nothing of a deleted device is then left in the storage
 * and the backups, and a new device with the same selector does not get its endpoint numbers.
 * @param {Array} devices - Every Gladys device.
 * @returns {Promise} Resolves once the storage is cleaned.
 * @example
 * await bridge.pruneStoredDevices(devices);
 */
MatterBridge.prototype.pruneStoredDevices = async function pruneStoredDevices(devices) {
  let orphans;
  try {
    const inGladys = new Set(devices.map(({ selector }) => endpointId(selector)));
    orphans = Array.from(this.storedDeviceIds()).filter((id) => !inGladys.has(id));
  } catch (e) {
    logger.warn(`Matter bridge: unable to list the stored endpoints: ${e.message}`);
    return;
  }
  // eslint-disable-next-line no-restricted-syntax
  for (const id of orphans) {
    // eslint-disable-next-line no-await-in-loop
    await this.eraseStoredDevice(id);
  }
};

/**
 * @description Apply the creation or update of one Gladys device to the bridge.
 * @param {object} device - Gladys device, with its features.
 * @returns {Promise} Resolves once the bridge is up to date.
 * @example
 * await bridge.syncDevice(device);
 */
MatterBridge.prototype.syncDevice = async function syncDevice(device) {
  if (!this.server) {
    return;
  }
  const exposure = await readExposure(this.gladys, this.serviceId);
  if (isExposed(device, exposure)) {
    await this.upsertDevice(device);
  } else {
    await this.removeDevice(device.id);
  }
};

/**
 * @description Expose a device, or update it when it is already exposed. A rename is applied in
 * place; any other change rebuilds its endpoints.
 * @param {object} device - Gladys device, with its features.
 * @returns {Promise<boolean>} True when the device is on the bridge afterwards.
 * @example
 * await bridge.upsertDevice(device);
 */
MatterBridge.prototype.upsertDevice = async function upsertDevice(device) {
  const plan = planDevice(device);
  if (!plan) {
    await this.removeDevice(device.id);
    return false;
  }
  const signature = planSignature(device, plan);
  const existing = this.devices.get(device.id);

  if (existing && existing.signature === signature) {
    if (existing.name !== device.name) {
      await existing.built.root.set({ bridgedDeviceBasicInformation: { nodeLabel: truncate(device.name) } });
      existing.name = device.name;
    }
    return true;
  }
  if (existing) {
    // The endpoints are deleted, so nothing of the former ones is left in the storage of
    // matter.js, and the new ones are given the numbers the former had. The numbers are kept until
    // the device is on the bridge again: should it fail to be built, a later sync gives them back.
    this.reservedNumbers.set(device.id, endpointNumbers(existing.built));
    await this.removeDevice(device.id, { forget: true });
  }
  return this.addDevice(device, plan, signature, this.reservedNumbers.get(device.id));
};

/**
 * @description Build the endpoints of a device and put them on the bridge. A device that cannot
 * be built is left out and named in the log, so it cannot take the whole bridge down.
 * @param {object} device - Gladys device.
 * @param {object} plan - Plan of the device.
 * @param {string} signature - Signature of the plan.
 * @param {object} [numbers] - Endpoint numbers the device had before being rebuilt, by endpoint id.
 * @returns {Promise<boolean>} True when the device was added.
 * @example
 * await bridge.addDevice(device, plan, signature);
 */
MatterBridge.prototype.addDevice = async function addDevice(device, plan, signature, numbers) {
  let built;
  try {
    built = buildEndpoints(
      this.matter,
      device,
      plan,
      {
        read: (feature) => this.readValue(feature),
        command: (feature, value) => this.bindings.command(device, feature, value),
        moved: (feature) => this.bindings.settleLater(feature.selector),
      },
      numbers,
    );
    await this.aggregator.add(built.root);
    // eslint-disable-next-line no-restricted-syntax
    for (const child of built.children) {
      // eslint-disable-next-line no-await-in-loop
      await built.root.add(child);
    }
  } catch (e) {
    logger.error(`Matter bridge: device ${device.selector} could not be exposed: ${e.message}`);
    if (built) {
      await built.root.delete().catch(() => null);
    }
    return false;
  }
  this.bindings.add(device, built);
  this.devices.set(device.id, { selector: device.selector, name: device.name, signature, built });
  this.reservedNumbers.delete(device.id);
  return true;
};

/**
 * @description Take a device off the bridge. Its endpoints are closed, not deleted: matter.js
 * then keeps their numbers, across restarts too, and gives them back when the device is exposed
 * again. Ecosystems know an endpoint by its number: a device unticked then ticked again in the
 * selection keeps its room, its name and its automations there.
 * @param {string} deviceId - Gladys device id.
 * @param {object} [options] - Options.
 * @param {boolean} [options.forget] - True to delete the endpoints and forget their numbers: the
 * device was deleted from Gladys, or is rebuilt under the numbers it had.
 * @returns {Promise} Resolves once the device is removed.
 * @example
 * await bridge.removeDevice(device.id);
 */
MatterBridge.prototype.removeDevice = async function removeDevice(deviceId, { forget = false } = {}) {
  const existing = this.devices.get(deviceId);
  if (!existing) {
    return;
  }
  this.bindings.remove(deviceId);
  this.devices.delete(deviceId);
  try {
    if (forget) {
      await existing.built.root.delete();
    } else {
      // Kept in the storage until it returns, or leaves Gladys (see forgetDevice and pruneStoredDevices).
      await existing.built.root.close();
    }
  } catch (e) {
    logger.warn(`Matter bridge: unable to remove device ${existing.selector}: ${e.message}`);
  }
};

/**
 * @description Forget a device deleted from Gladys: its endpoints are deleted from the bridge, or
 * erased from the storage of matter.js when it was taken off the bridge before, so that nothing of
 * it is left in the storage and in the backups, and a new device with the same selector does not
 * get its endpoint numbers.
 * @param {string} deviceId - Gladys device id.
 * @param {string} [selector] - Gladys selector of the device, to erase the endpoints it left in the
 * storage when it is not on the bridge.
 * @returns {Promise} Resolves once the device is forgotten.
 * @example
 * await bridge.forgetDevice(device.id, device.selector);
 */
MatterBridge.prototype.forgetDevice = async function forgetDevice(deviceId, selector) {
  this.reservedNumbers.delete(deviceId);
  if (this.devices.has(deviceId)) {
    await this.removeDevice(deviceId, { forget: true });
    return;
  }
  // Without a node, the next start erases them (see pruneStoredDevices). matter.js does nothing for a
  // device it stores nothing of.
  if (selector !== undefined && this.server) {
    await this.eraseStoredDevice(endpointId(selector));
  }
};

/**
 * @description Erase the endpoints of a device that is not on the bridge from the storage of
 * matter.js, children included, and release their numbers. They are closed, so no Endpoint is left
 * to delete them: the store of the root endpoint is erased by its id under the aggregator, matter.js
 * being handed the fields of an endpoint it reads to find that store (checked against the real
 * matter.js in realMatter.test.js).
 * @param {string} id - Endpoint id of the device, from endpointId.
 * @returns {Promise} Resolves once the endpoints are erased.
 * @example
 * await bridge.eraseStoredDevice('kitchen-light');
 */
MatterBridge.prototype.eraseStoredDevice = async function eraseStoredDevice(id) {
  try {
    const { ServerNodeStore } = this.matter.main;
    await this.server.env
      .get(ServerNodeStore)
      .endpointStores.eraseStoreForEndpoint({ id, maybeId: id, maybeNumber: undefined, owner: this.aggregator });
  } catch (e) {
    logger.warn(`Matter bridge: unable to erase the stored endpoints of ${id}: ${e.message}`);
  }
};

/**
 * @description List the Gladys devices the bridge can expose, with the Matter functions each one
 * becomes.
 * @returns {Promise<Array>} [{ name, selector, functions }].
 * @example
 * await bridge.getCompatibleDevices();
 */
MatterBridge.prototype.getCompatibleDevices = async function getCompatibleDevices() {
  const devices = await this.gladys.device.get();
  return devices
    .map((device) => ({ device, plan: planDevice(device) }))
    .filter(({ plan }) => plan)
    .map(({ device, plan }) => ({
      name: device.name,
      selector: device.selector,
      functions: [...plan.functions.map(({ adapter }) => adapter.key), ...(plan.battery ? ['battery'] : [])],
    }));
};

/**
 * @description Describe the bridge for the settings page.
 * @returns {Promise<object>} Configuration, state, pairing codes and paired ecosystems.
 * @example
 * await bridge.getStatus();
 */
MatterBridge.prototype.getStatus = async function getStatus() {
  if (this.online) {
    await this.ensureCommissionable();
  }
  const { exposureMode, exposedDevices } = await readExposure(this.gladys, this.serviceId);
  const status = {
    enabled: await this.isEnabled(),
    hasIpv6: checkIpv6(undefined, { allowLinkLocal: true }).hasIpv6,
    matterbridgeEnabled: await this.isMatterbridgeEnabled(),
    port: getPort(),
    running: this.online,
    error: this.lastError,
    errorCode: this.lastErrorCode,
    exposureMode,
    exposedDevices,
    exposedCount: this.devices.size,
    commissioned: false,
    qrPairingCode: null,
    manualPairingCode: null,
    fabrics: [],
  };
  // A stop queued meanwhile may have closed the node.
  if (this.online && this.server) {
    const { commissioning, operationalCredentials } = this.server.state;
    const pairingCodes = commissioning.pairingCodes || {};
    status.commissioned = commissioning.commissioned;
    status.qrPairingCode = pairingCodes.qrPairingCode || null;
    status.manualPairingCode = pairingCodes.manualPairingCode || null;
    status.fabrics = operationalCredentials.fabrics.map(({ fabricIndex, label, vendorId }) => ({
      fabricIndex,
      label,
      vendorId,
    }));
  }
  return status;
};

/**
 * @description Turn the bridge on or off. Turning it on is not refused without IPv6, as for the
 * Matter controller: the page warns about it, and a bridge that cannot start reports why. It is
 * refused while the Matterbridge integration is enabled, as both need the same port.
 * @param {boolean} enabled - True to turn the bridge on.
 * @returns {Promise<object>} The new status.
 * @throws {ConflictError} When turned on while the Matterbridge integration is enabled.
 * @example
 * await bridge.setEnabled(true);
 */
MatterBridge.prototype.setEnabled = async function setEnabled(enabled) {
  if (enabled && (await this.isMatterbridgeEnabled())) {
    throw new ConflictError(`The Matterbridge integration is enabled and uses port ${MATTER_BRIDGE_PORT}`);
  }
  await this.gladys.variable.setValue(VARIABLES.ENABLED, String(enabled), this.serviceId);
  if (enabled) {
    await this.start();
  } else {
    await this.stop();
  }
  return this.getStatus();
};

/**
 * @description Save which devices the bridge exposes and apply it at once.
 * @param {object} config - New exposure settings.
 * @param {string} config.exposureMode - 'all' or 'selection'.
 * @param {Array<string>} config.exposedDevices - Selectors of the selected devices.
 * @returns {Promise<object>} The new status.
 * @example
 * await bridge.saveConfig({ exposureMode: 'all', exposedDevices: [] });
 */
MatterBridge.prototype.saveConfig = async function saveConfig({ exposureMode, exposedDevices }) {
  if (!Object.values(EXPOSURE_MODES).includes(exposureMode)) {
    throw new BadParameters('exposureMode must be "all" or "selection"');
  }
  if (!Array.isArray(exposedDevices) || exposedDevices.some((selector) => typeof selector !== 'string')) {
    throw new BadParameters('exposedDevices must be an array of selectors');
  }

  // Both settings are saved, or none: should the mode fail to be written, the list goes back to
  // what it was, so the bridge keeps exposing what it exposed before.
  const previousDevices = await this.gladys.variable.getValue(VARIABLES.EXPOSED_DEVICES, this.serviceId);
  await this.gladys.variable.setValue(VARIABLES.EXPOSED_DEVICES, JSON.stringify(exposedDevices), this.serviceId);
  try {
    await this.gladys.variable.setValue(VARIABLES.EXPOSURE_MODE, exposureMode, this.serviceId);
  } catch (e) {
    await this.restoreExposedDevices(previousDevices);
    throw e;
  }

  // Checked once the changes queued before are done: a stop queued earlier leaves nothing to sync.
  await this.enqueue(async () => {
    if (this.server) {
      await this.syncAll();
    }
  });
  return this.getStatus();
};

/**
 * @description Put back the list of exposed devices saved before a failed change.
 * @param {string|null} previousDevices - Raw value of the list before the change, null when there
 * was none.
 * @returns {Promise} Resolves once the list is restored.
 * @example
 * await bridge.restoreExposedDevices('["kitchen-light"]');
 */
MatterBridge.prototype.restoreExposedDevices = async function restoreExposedDevices(previousDevices) {
  if (previousDevices === null || previousDevices === undefined) {
    await this.gladys.variable.destroy(VARIABLES.EXPOSED_DEVICES, this.serviceId);
  } else {
    await this.gladys.variable.setValue(VARIABLES.EXPOSED_DEVICES, previousDevices, this.serviceId);
  }
};

module.exports = MatterBridge;

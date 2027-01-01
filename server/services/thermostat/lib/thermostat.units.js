const { getDevicesOff, broadcastConfigUpdated, DEVICES_OFF_PARAM } = require('./thermostat.state');
const { buildParamsConfig, isExternal } = require('./thermostat.deviceConfig');
const { clearDevicesOff } = require('./thermostat.scheduleDevice');

/**
 * @description The real devices an external thermostat drives, the main one
 * first (A.0.5). Each is the thermostat's config with the features of that
 * device in place of the main one's, so everything written for one real device
 * — its stop, its start, its setpoint — applies to each of them as it is.
 * @param {object} config - Thermostat config object.
 * @returns {Array<object>} One config per real device.
 * @example
 * externalUnits(config).map((unit) => unit.target_feature);
 */
function externalUnits(config) {
  return [
    config,
    ...(config.other_devices || []).map((other) => ({
      ...config,
      target_feature: other.target,
      mode_feature: other.mode,
      power_feature: other.power,
      state_feature: other.state,
      other_devices: [],
    })),
  ];
}

/**
 * @description The pilot-wire modules a thermostat drives, the main one first.
 * @param {object} config - Thermostat config object.
 * @returns {Array<string>} The pilot-wire feature selectors.
 * @example
 * pilotWireModules(config); // ['heater-1-order', 'heater-2-order']
 */
function pilotWireModules(config) {
  return config.pilot_wire_features;
}

/**
 * @description The devices of a thermostat that were switched off by hand and
 * are kept off while the others go on (A.0.5): the setpoint of a real device,
 * or the pilot wire of a module. One whose rest has ended is no longer aside,
 * nor is a real device with no power left to follow. Never all of them: a
 * thermostat with nothing left to drive is a stopped one, and the param can only
 * say so when the devices still on were taken out of the form.
 * @param {object} device - The thermostat device, params included.
 * @param {object} config - Its config.
 * @returns {Set<string>} The selectors set aside.
 * @example
 * devicesAside(device, config).has('heater-2-order');
 */
function devicesAside(device, config) {
  const units = isExternal(config)
    ? externalUnits(config).map((unit) => ({ selector: unit.target_feature, canRest: Boolean(unit.power_feature) }))
    : pilotWireModules(config).map((selector) => ({ selector, canRest: true }));
  const off = getDevicesOff(device);
  const now = Date.now();
  const aside = units
    .filter(({ selector, canRest }) => canRest && off.has(selector))
    .map(({ selector }) => selector)
    .filter((selector) => off.get(selector) === null || off.get(selector) > now);
  return new Set(aside.length < units.length ? aside : []);
}

// The last task of each queue, by service instance then by queue name.
const queues = new WeakMap();
const DEVICES_OFF_QUEUE = 'devices-off';

/**
 * @description Run the tasks of a queue one after the other, in the order they
 * were asked for: each waits for the previous one, whether it failed or not.
 * @param {string} name - The queue.
 * @param {Function} task - What to run.
 * @returns {Promise<any>} What the task returns.
 * @example
 * await inTurn.call(this, 'report heater-order', () => followReport());
 */
async function inTurn(name, task) {
  if (!queues.has(this)) {
    queues.set(this, new Map());
  }
  const pending = queues.get(this);
  const previous = pending.get(name);
  const run = (async () => {
    // What the previous task became is its caller's concern.
    await Promise.allSettled([previous]);
    return task();
  })();
  pending.set(name, run);
  try {
    return await run;
  } finally {
    // Nobody is waiting behind it: the queue is forgotten.
    if (pending.get(name) === run) {
      pending.delete(name);
    }
  }
}

/**
 * @description Run the changes of the devices set aside one after the other.
 * Two modules switched off by one vendor scene report at the same time: each
 * read the list before the other had written it, and one of them was forgotten
 * and switched on again by the next pass. A save of the form carries the list
 * over, and waits its turn for the same reason.
 * @param {Function} task - The change, reading and writing the param.
 * @returns {Promise<any>} What the task returns.
 * @example
 * await oneAtATime.call(this, () => clearDevicesOff(device.id));
 */
async function oneAtATime(task) {
  return inTurn.call(this, DEVICES_OFF_QUEUE, task);
}

/**
 * @description Follow the changes made on the devices of one thermostat one
 * after the other, whichever device each comes from. The last module on is
 * switched off, which stops the thermostat, while another is switched on: read
 * halfway through that stop, the thermostat looked stopped from Gladys, and the
 * module switched on was lost. Not the queue of the devices set aside, which
 * these changes wait for themselves.
 * @param {object} device - The thermostat device.
 * @param {Function} drives - Given its config, whether the change is still for it.
 * @param {Function} task - What to do, given the thermostat and its config as the
 * previous change left them.
 * @returns {Promise<void>}
 * @example
 * await inThermostatTurn.call(this, device, (config) => config.other_devices.length > 0, async (fresh) => {});
 */
async function inThermostatTurn(device, drives, task) {
  await inTurn.call(this, `thermostat ${device.id}`, async () => {
    const devices = await this.gladys.device.get({ service: 'thermostat' });
    const fresh = devices.find((candidate) => candidate.id === device.id);
    const config = fresh ? buildParamsConfig(fresh) : null;
    // Deleted, or given other devices, while it waited.
    if (config && drives(config)) {
      await task(fresh, config);
    }
  });
}

/**
 * @description Rewrite the devices set aside on a thermostat, from its params
 * as the database holds them.
 * @param {object} device - The thermostat device.
 * @param {Function} change - Given the set in force and the config, returns the
 * selectors to keep aside with the end of their rest, or null to change nothing.
 * @returns {Promise<object|null>} The thermostat with its new params, or null
 * when nothing changed.
 * @example
 * await rewriteDevicesOff.call(this, device, () => new Map());
 */
async function rewriteDevicesOff(device, change) {
  return oneAtATime.call(this, async () => {
    const devices = await this.gladys.device.get({ service: 'thermostat' });
    const fresh = devices.find((candidate) => candidate.id === device.id);
    if (!fresh) {
      return null;
    }
    const config = buildParamsConfig(fresh);
    const off = getDevicesOff(fresh);
    const aside = new Map([...devicesAside(fresh, config)].map((selector) => [selector, off.get(selector)]));
    const next = change(aside, config);
    if (!next) {
      return null;
    }
    const value = next.size > 0 ? JSON.stringify(Object.fromEntries(next)) : '';
    await this.gladys.device.setParam(fresh, DEVICES_OFF_PARAM, value);
    // The card of a pilot-wire heater shows the order of a module still driven.
    broadcastConfigUpdated.call(this);
    return {
      ...fresh,
      params: [...fresh.params.filter((param) => param.name !== DEVICES_OFF_PARAM), { name: DEVICES_OFF_PARAM, value }],
    };
  });
}

/**
 * @description Set devices switched off by hand aside, while others are left to
 * go on.
 * @param {object} device - The thermostat device.
 * @param {Array<string>} selectors - The setpoints, or pilot wires, switched off.
 * @param {number|null} until - When they are driven again, or null with no end.
 * @returns {Promise<boolean>} False when no other device is left on: the
 * thermostat itself is then the one to stop.
 * @example
 * await setDevicesAside.call(this, device, ['heater-2-order'], null);
 */
async function setDevicesAside(device, selectors, until) {
  const updated = await rewriteDevicesOff.call(this, device, (aside, config) => {
    const driven = isExternal(config)
      ? externalUnits(config).map((unit) => unit.target_feature)
      : pilotWireModules(config);
    if (driven.every((selector) => aside.has(selector) || selectors.includes(selector))) {
      return null;
    }
    const next = new Map(aside);
    selectors.forEach((selector) => next.set(selector, until));
    return next;
  });
  return updated !== null;
}

/**
 * @description Drive devices set aside again.
 * @param {object} device - The thermostat device.
 * @param {Array<string>} selectors - The setpoints, or pilot wires, switched on.
 * @returns {Promise<object|null>} The thermostat with its new params, or null
 * when none of them was aside.
 * @example
 * await takeDevicesBack.call(this, device, ['heater-2-order']);
 */
async function takeDevicesBack(device, selectors) {
  return rewriteDevicesOff.call(this, device, (aside) =>
    selectors.some((selector) => aside.has(selector))
      ? new Map([...aside].filter(([selector]) => !selectors.includes(selector)))
      : null,
  );
}

/**
 * @description Drive every device of a thermostat again.
 * @param {object} device - The thermostat device.
 * @returns {Promise<void>}
 * @example
 * await takeAllDevicesBack.call(this, device);
 */
async function takeAllDevicesBack(device) {
  if (await oneAtATime.call(this, () => clearDevicesOff(device.id))) {
    broadcastConfigUpdated.call(this);
  }
}

module.exports = {
  externalUnits,
  pilotWireModules,
  devicesAside,
  inTurn,
  inThermostatTurn,
  oneAtATime,
  setDevicesAside,
  takeDevicesBack,
  takeAllDevicesBack,
};

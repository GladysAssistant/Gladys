const logger = require('../../../utils/logger');
const { BadParameters } = require('../../../utils/coreErrors');
const {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  THERMOSTAT_MODE,
  THERMOSTAT_OPERATING_STATE,
  THERMOSTAT_PRESET,
  THERMOSTAT_ACTIVE_PRESET,
} = require('../../../utils/constants');
const { THERMOSTAT_TYPES, DEFAULT_THERMOSTAT_TYPE, defaultTempRange } = require('../../../utils/thermostatConstants');
const {
  parseSelectorList,
  serializeSelectorList,
  parseOtherDevices,
  serializeOtherDevices,
  parseDevicesOff,
} = require('../../../utils/thermostatSelectorList');
const { toNumber } = require('./thermostat.deviceConfig');
const { DEVICES_OFF_PARAM } = require('./thermostat.state');
const { oneAtATime } = require('./thermostat.units');

// The params that make an external thermostat drive a real device: its
// setpoint, its running state, its mode and its power. A pilot-wire heater has
// none: it takes an order (C.1.1). A real thermostat never carries a pilot wire:
// given one, it is a `pilot-wire` thermostat.
const EXTERNAL_SETPOINT_PARAMS = [
  'THERMOSTAT_TARGET_FEATURE',
  'THERMOSTAT_STATE_FEATURE',
  'THERMOSTAT_MODE_FEATURE',
  'THERMOSTAT_POWER_FEATURE',
  'THERMOSTAT_OTHER_DEVICES',
];

// Runtime state kept as params rather than features: a hold, a stop the
// programme or a pilot-wire module made, and the end of one made on the unit
// are bookkeeping of the regulation loop, not properties of the equipment. No
// form sends them, so they are carried over on save instead of being wiped.
const RUNTIME_PARAMS = [
  'THERMOSTAT_MANUAL_SETPOINT',
  'THERMOSTAT_MANUAL_UNTIL',
  'THERMOSTAT_SCHEDULE_STOP',
  'THERMOSTAT_REMOTE_STOP_UNTIL',
  'THERMOSTAT_MODULE_STOP',
  'THERMOSTAT_DEVICES_OFF',
];

// Params the integration owns. Anything else sent by a client is dropped rather
// than persisted, so the device never carries unknown regulation settings.
const ALLOWED_PARAMS = [
  'THERMOSTAT_TEMPERATURE_FEATURE',
  'THERMOSTAT_HUMIDITY_FEATURE',
  'THERMOSTAT_SWITCH_FEATURE',
  // A pilot-wire heater takes an order rather than a contact: the same actuator
  // slot, driven with six orders instead of on/off.
  'THERMOSTAT_PILOT_WIRE_FEATURE',
  // The order each preset sends that heater when it regulates itself.
  'THERMOSTAT_PILOT_WIRE_ORDER_FROST',
  'THERMOSTAT_PILOT_WIRE_ORDER_AWAY',
  'THERMOSTAT_PILOT_WIRE_ORDER_ECO',
  'THERMOSTAT_PILOT_WIRE_ORDER_NIGHT',
  'THERMOSTAT_PILOT_WIRE_ORDER_COMFORT',
  // And the order a heater Gladys regulates is sent while the room is warm enough.
  'THERMOSTAT_PILOT_WIRE_STANDBY_ORDER',
  'THERMOSTAT_TYPE',
  'THERMOSTAT_TARGET_FEATURE',
  'THERMOSTAT_STATE_FEATURE',
  'THERMOSTAT_MODE_FEATURE',
  'THERMOSTAT_POWER_FEATURE',
  // The other real devices given the same setpoint (A.0.5).
  'THERMOSTAT_OTHER_DEVICES',
  'THERMOSTAT_WINDOW_FEATURE',
  'THERMOSTAT_WINDOW_DELAY',
  'THERMOSTAT_MODE',
  'THERMOSTAT_CONTROL_TYPE',
  'THERMOSTAT_MIN_TEMP',
  'THERMOSTAT_MAX_TEMP',
  'THERMOSTAT_TEMP_UNIT',
  'THERMOSTAT_MANUAL_DURATION',
  // The manual hold and the stops — of the programme, of the unit and of the
  // module. Not settings the edit form offers, but params all the same: they
  // have to survive a save, see RUNTIME_PARAMS above.
  'THERMOSTAT_MANUAL_SETPOINT',
  'THERMOSTAT_MANUAL_UNTIL',
  'THERMOSTAT_SCHEDULE_STOP',
  'THERMOSTAT_REMOTE_STOP_UNTIL',
  'THERMOSTAT_MODULE_STOP',
  'THERMOSTAT_DEVICES_OFF',
  'THERMOSTAT_PRESET_FROST',
  'THERMOSTAT_PRESET_AWAY',
  'THERMOSTAT_PRESET_ECO',
  'THERMOSTAT_PRESET_NIGHT',
  'THERMOSTAT_PRESET_COMFORT',
  'THERMOSTAT_HYSTERESIS_START',
  'THERMOSTAT_HYSTERESIS_STOP',
  'THERMOSTAT_TPI_CYCLE_TIME',
  'THERMOSTAT_TPI_PROPORTIONAL_BAND',
];

/**
 * @description Build the state features a thermostat carries besides its
 * setpoint: which temperature it aims for, what the machine does, and whether it
 * is currently heating. They are features rather than service variables because
 * they are state of the device: on a feature, a scene can read and write them,
 * and MQTT, HomeKit and Gladys Plus see them.
 * @param {object} device - The device being created, for its external_id.
 * @param {boolean} external - Whether the real thermostat runs itself.
 * @returns {Array} The features to create alongside the setpoint.
 * @example
 * buildStateFeatures({ external_id: 'thermostat:living-room' }, false);
 */
function buildStateFeatures(device, external) {
  // The external_id, never the selector: it is the same string on a create and
  // on every later save, while the selector does not exist yet on the create and
  // is a slug of it afterwards. Keying on the selector renamed these features on
  // the first edit, which deletes and recreates them — losing the preset and the
  // mode the user had set, their history, and breaking any scene that pointed at
  // them. The setpoint feature is built on the external_id by the front for the
  // same reason.
  const base = device.external_id || device.selector;
  const preset = {
    name: 'Preset',
    external_id: `${base}:preset`,
    selector: `${base}:preset`,
    read_only: false,
    has_feedback: false,
    min: THERMOSTAT_PRESET.SCHEDULE,
    max: THERMOSTAT_PRESET.COMFORT,
    category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
    type: DEVICE_FEATURE_TYPES.THERMOSTAT.PRESET,
  };
  const activePreset = {
    // Written by the regulation loop, never by a client: the preset feature says
    // what the thermostat was asked to follow — `schedule` for a programme —
    // while this one says what is in force, and changes when the programme moves
    // on. It is the one a scene starts on when the preset changes (B.4).
    name: 'Active preset',
    external_id: `${base}:active-preset`,
    selector: `${base}:active-preset`,
    read_only: true,
    has_feedback: false,
    min: THERMOSTAT_ACTIVE_PRESET.OFF,
    max: THERMOSTAT_ACTIVE_PRESET.COMFORT,
    category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
    type: DEVICE_FEATURE_TYPES.THERMOSTAT.ACTIVE_PRESET,
  };
  const mode = {
    name: 'Mode',
    external_id: `${base}:mode`,
    selector: `${base}:mode`,
    read_only: false,
    has_feedback: false,
    min: THERMOSTAT_MODE.OFF,
    max: THERMOSTAT_MODE.COOLING,
    category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
    type: DEVICE_FEATURE_TYPES.THERMOSTAT.MODE,
  };
  if (external) {
    // The real device owns its setpoint and its running state, and mirroring
    // them here would give the house two of each, drifting apart.
    //
    // The presets and the mode are the exceptions, because they are Gladys's own
    // state rather than the appliance's. No thermostat publishes Gladys's preset
    // vocabulary; and "stopped by Gladys" is a decision this service takes — it
    // is what tells the regulation loop to leave the device alone, and a real
    // thermostat may not even expose a mode of its own (Netatmo does not).
    // Stopping the appliance is a separate act, done through
    // THERMOSTAT_MODE_FEATURE when it has one, plus the frost setpoint.
    return [preset, activePreset, mode];
  }
  return [
    preset,
    activePreset,
    mode,
    {
      // Written by the regulation loop, never by a client: a virtual thermostat
      // knows whether it is heating, and saying so on a standard feature makes it
      // visible to HomeKit rather than to this widget only.
      name: 'Operating state',
      external_id: `${base}:operating-state`,
      selector: `${base}:operating-state`,
      read_only: true,
      has_feedback: false,
      min: THERMOSTAT_OPERATING_STATE.IDLE,
      max: THERMOSTAT_OPERATING_STATE.COOLING,
      category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
      type: DEVICE_FEATURE_TYPES.THERMOSTAT.OPERATING_STATE,
    },
  ];
}

/**
 * @description Check the other real devices of an external thermostat (A.0.5):
 * one without a setpoint, or listed twice, is refused rather than dropped, so
 * nobody believes it is driven.
 * @param {string} value - The THERMOSTAT_OTHER_DEVICES param as sent.
 * @param {Array} params - The params of the thermostat.
 * @returns {string} The param to store.
 * @example
 * checkOtherDevices('[{"target":"radiator-2-setpoint"}]', params);
 */
function checkOtherDevices(value, params) {
  if (!value) {
    return '';
  }
  let sent = null;
  try {
    sent = JSON.parse(value);
  } catch (e) {
    throw new BadParameters('Thermostat: THERMOSTAT_OTHER_DEVICES is not a JSON array');
  }
  const { value: mainTarget } = params.find((param) => param.name === 'THERMOSTAT_TARGET_FEATURE');
  const devices = parseOtherDevices(sent, mainTarget);
  if (!Array.isArray(sent) || devices.length !== sent.length) {
    throw new BadParameters('Thermostat: each other device needs a setpoint feature, listed once');
  }
  return serializeOtherDevices(devices);
}

/**
 * @description The devices switched off by hand to keep on a save (A.0.5): only
 * those still driven. One taken out of the form then put back would otherwise be
 * found switched off, long after anyone pressed anything.
 * @param {string} value - The stored THERMOSTAT_DEVICES_OFF.
 * @param {Array<object>} params - The params being saved, normalised.
 * @returns {string} The param to store.
 * @example
 * keepDevicesOff('{"heater-2-order":null}', params); // '' without that heater
 */
function keepDevicesOff(value, params) {
  const paramValue = (name) => {
    const param = params.find((candidate) => candidate.name === name);
    return param && param.value;
  };
  const driven = [
    ...parseSelectorList(paramValue('THERMOSTAT_PILOT_WIRE_FEATURE')),
    paramValue('THERMOSTAT_TARGET_FEATURE'),
    ...parseOtherDevices(paramValue('THERMOSTAT_OTHER_DEVICES')).map((other) => other.target),
  ];
  const kept = [...parseDevicesOff(value)].filter(([selector]) => driven.includes(selector));
  return kept.length > 0 ? JSON.stringify(Object.fromEntries(kept)) : '';
}

/**
 * @description Create a thermostat device linked to this service.
 * The payload is narrowed to what this integration owns: at most a single
 * thermostat/target-temperature feature and the known THERMOSTAT_* params.
 * Forwarding the request body as-is would let a client persist arbitrary
 * features and params on the device.
 *
 * A virtual thermostat carries its own setpoint feature: Gladys is the
 * thermostat, so the setpoint has to live somewhere. An external one carries
 * none — its setpoint is a feature of the real device, named by
 * THERMOSTAT_TARGET_FEATURE, and creating a second one here would give the
 * house two setpoints that drift apart.
 * @param {object} device - Device to create.
 * @returns {Promise<object>} Created device.
 * @example
 * await saveDevice.call(this, { name: 'Thermostat Salon', ... });
 */
async function saveDevice(device) {
  logger.info(`Thermostat: Creating device "${device.name}"`);

  // Copies: the rules below rewrite some values, and the caller's payload is
  // not theirs to change.
  const params = (device.params || [])
    .filter((param) => ALLOWED_PARAMS.includes(param.name))
    .map((param) => ({ ...param }));

  // `device.create` deletes every param the payload leaves out. The hold is
  // runtime state the edit form knows nothing about, so saving the form would
  // silently drop it — and the next regulation pass would overwrite the setpoint
  // the user, a scene or the physical dial had just chosen. Carry it over from
  // the device as it stands, unless the caller sent it explicitly.
  if (device.selector) {
    const devices = await this.gladys.device.get({ service: 'thermostat' });
    const existing = (devices || []).find((candidate) => candidate.selector === device.selector);
    const existingParams = (existing && existing.params) || [];
    RUNTIME_PARAMS.forEach((name) => {
      if (params.some((param) => param.name === name)) {
        return;
      }
      const carried = existingParams.find((param) => param.name === name);
      if (carried) {
        params.push({ name, value: carried.value });
      }
    });
  }

  const typeParam = params.find((param) => param.name === 'THERMOSTAT_TYPE');
  const pilotWireParam = params.find((param) => param.name === 'THERMOSTAT_PILOT_WIRE_FEATURE');
  // One actuator or several (A.0.5), stored in one format whoever saves them.
  params
    .filter((param) => ['THERMOSTAT_SWITCH_FEATURE', 'THERMOSTAT_PILOT_WIRE_FEATURE'].includes(param.name))
    .forEach((param) => {
      param.value = serializeSelectorList(parseSelectorList(param.value));
    });
  const pilotWire = !!(pilotWireParam && pilotWireParam.value);
  // A real thermostat given a pilot wire was how a heater regulating itself was
  // saved before it had a type of its own: it is saved as one now.
  if (typeParam && typeParam.value === THERMOSTAT_TYPES.EXTERNAL && pilotWire) {
    typeParam.value = THERMOSTAT_TYPES.PILOT_WIRE;
  }
  const thermostatType = (typeParam && typeParam.value) || DEFAULT_THERMOSTAT_TYPE;
  // A pilot-wire heater is driven by an order on either of its types (C.1.1):
  // the type only says who regulates it. It owns its setpoint feature and
  // carries the state features of a virtual thermostat, and none of a real
  // device's.
  const external = thermostatType === THERMOSTAT_TYPES.EXTERNAL;
  const heaterRegulates = thermostatType === THERMOSTAT_TYPES.PILOT_WIRE;
  if (heaterRegulates && !pilotWire) {
    throw new Error('Thermostat: a pilot-wire thermostat needs a THERMOSTAT_PILOT_WIRE_FEATURE param');
  }

  // A pilot-wire heater only heats, and its orders are never pulsed within a
  // cycle (C.1.1): a cooling mode or TPI saved with one would describe a
  // thermostat the loop does not run. Held here as well as in the form, so a
  // client writing the params directly cannot save one either. A real device's
  // setpoint left behind would be written to by nothing, and is cleared.
  if (pilotWire) {
    params.forEach((param) => {
      // A switch alongside would be a second actuator for the same heater.
      if (EXTERNAL_SETPOINT_PARAMS.includes(param.name) || param.name === 'THERMOSTAT_SWITCH_FEATURE') {
        param.value = '';
      }
      if (param.name === 'THERMOSTAT_MODE' && param.value === 'cooling') {
        param.value = 'heating';
      }
      if (param.name === 'THERMOSTAT_CONTROL_TYPE' && param.value === 'tpi') {
        param.value = 'hysteresis';
      }
    });
  }

  // An inverted range bounds nothing anyone could mean, and one with no width
  // pins the dial to a single value: refused here as in the form, so a client
  // writing the params directly cannot save one either. A
  // missing bound is the default its readers take, in the thermostat's unit:
  // a minimum of 40 saved alone was compared with the default maximum of 35 by
  // the clamp and the widget, and dropped for the default range without a word.
  // A heater regulating itself takes no range, and the form hides the fields.
  if (!heaterRegulates) {
    const paramValue = (name) => {
      const param = params.find((candidate) => candidate.name === name);
      return param ? param.value : undefined;
    };
    const defaults = defaultTempRange(paramValue('THERMOSTAT_TEMP_UNIT'));
    const min = toNumber(paramValue('THERMOSTAT_MIN_TEMP'), defaults.min);
    const max = toNumber(paramValue('THERMOSTAT_MAX_TEMP'), defaults.max);
    if (min >= max) {
      throw new BadParameters(`Thermostat: the minimum temperature ${min} is not below the maximum ${max}`);
    }
  }

  const features = (device.features || []).filter(
    (feature) =>
      feature.category === DEVICE_FEATURE_CATEGORIES.THERMOSTAT &&
      feature.type === DEVICE_FEATURE_TYPES.THERMOSTAT.TARGET_TEMPERATURE,
  );

  if (external) {
    const targetParam = params.find((param) => param.name === 'THERMOSTAT_TARGET_FEATURE');
    if (!targetParam || !targetParam.value) {
      throw new Error('Thermostat: an external thermostat needs a THERMOSTAT_TARGET_FEATURE param');
    }
  }
  const otherDevicesParam = params.find((param) => param.name === 'THERMOSTAT_OTHER_DEVICES');
  if (otherDevicesParam) {
    otherDevicesParam.value = external ? checkOtherDevices(otherDevicesParam.value, params) : '';
  }
  const devicesOffParam = params.find((param) => param.name === DEVICES_OFF_PARAM);
  if (devicesOffParam) {
    devicesOffParam.value = keepDevicesOff(devicesOffParam.value, params);
  }
  if (!external && features.length === 0) {
    throw new Error('Thermostat: a thermostat device needs a thermostat/target-temperature feature');
  }

  const createdDevice = await this.gladys.device.create({
    id: device.id,
    name: device.name,
    selector: device.selector,
    external_id: device.external_id,
    room_id: device.room_id,
    model: device.model,
    should_poll: false,
    // The state features are built here rather than taken from the payload: they
    // are not the client's to shape, and a device saved before they existed gets
    // them on its next save.
    // The setpoint is saved by this service itself, clamped (D.0): with
    // `has_feedback: false` the core saved the value as requested right after,
    // undoing the clamp and writing a second history row.
    features: [
      ...(external ? [] : features.slice(0, 1).map((feature) => ({ ...feature, has_feedback: true }))),
      ...buildStateFeatures(device, external),
    ],
    params,
    service_id: this.serviceId,
  });
  // The window sensor and the feature set may have changed: drop the caches
  // derived from them so the next read rebuilds them.
  this.invalidateDeviceCaches();
  return createdDevice;
}

/**
 * @description Create or save a thermostat, in turn with the changes of the
 * devices switched off by hand: the save carries them over, and one switched off
 * between its read and its write was driven again by the next pass (A.0.5).
 * @param {object} device - Device to create.
 * @returns {Promise<object>} Created device.
 * @example
 * await gladys.services.thermostat.device.createDevice({ name: 'Thermostat Salon', ... });
 */
async function createDevice(device) {
  return oneAtATime.call(this, () => saveDevice.call(this, device));
}

module.exports = { createDevice, buildStateFeatures, ALLOWED_PARAMS, RUNTIME_PARAMS };

const logger = require('../../../utils/logger');
const {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  EVENTS,
  WEBSOCKET_MESSAGE_TYPES,
  THERMOSTAT_MODE,
  THERMOSTAT_PRESET,
  THERMOSTAT_ACTIVE_PRESET,
  THERMOSTAT_OPERATING_STATE,
} = require('../../../utils/constants');
const { PRESETS } = require('../../../utils/thermostatConstants');
const { parseDevicesOff } = require('../../../utils/thermostatSelectorList');

const APPLY_DEBOUNCE_MS = 2000;

// The manual hold, as device params. A hold is bookkeeping of this regulation
// loop rather than a property of the equipment, so it is not a feature — but it
// is per-device configuration-shaped state, which is what params are for.
const MANUAL_SETPOINT_PARAM = 'THERMOSTAT_MANUAL_SETPOINT';
const MANUAL_UNTIL_PARAM = 'THERMOSTAT_MANUAL_UNTIL';

// A stop this service made itself: a thermostat left on the Off point of a
// programme it no longer follows, or of one emptied of its points (E.6). It is
// the programme's Off carried over, not a person's choice, so the next programme
// that takes the thermostat over lifts it — while a stop made by hand stays
// until a person lifts it. Any mode written on the thermostat afterwards makes
// the stop, or the start, the writer's own.
const SCHEDULE_STOP_PARAM = 'THERMOSTAT_SCHEDULE_STOP';

// A stop pressed on a pilot-wire heater's module: OFF on its own button, its
// app or its scene (C.1.1). Only such a stop is lifted by another order the
// module reports. A stop made from Gladys stays one: a module that reboots
// and reports comfort, or a vendor programme left on, must not start a heater
// someone stopped from the widget. Any mode written on the thermostat
// afterwards makes the stop, or the start, the writer's own.
const MODULE_STOP_PARAM = 'THERMOSTAT_MODULE_STOP';

// A stop made on the unit itself — its remote, its vendor app — on a thermostat
// following a programme: when it ends, as a timestamp, the programme's next
// point. A stop that nobody made looks the same from here (a write that timed
// out after the unit obeyed, a unit coming back off after a power cut), and
// kept like the widget's it left the house without heating until someone
// noticed (C.0.1). Any mode written on the thermostat lifts it sooner.
// Without a programme the stop has no end, and the param reads
// REMOTE_STOP_NO_END: it still says the unit made it, which is what lets the
// remote start this thermostat again and not one stopped from Gladys.
const REMOTE_STOP_UNTIL_PARAM = 'THERMOSTAT_REMOTE_STOP_UNTIL';
const REMOTE_STOP_NO_END = 'unit';

// The devices switched off by hand on a thermostat driving several (A.0.5): a
// JSON object, the selector of each -> when it is driven again, or null.
const DEVICES_OFF_PARAM = 'THERMOSTAT_DEVICES_OFF';

// THERMOSTAT_PRESET is an integer enum on the feature, while a schedule
// transition and the THERMOSTAT_PRESET_* params name their preset. This is the
// one place that maps between the two.
const PRESET_NAME_BY_VALUE = {
  [THERMOSTAT_PRESET.SCHEDULE]: 'schedule',
  [THERMOSTAT_PRESET.FROST]: 'frost',
  [THERMOSTAT_PRESET.AWAY]: 'away',
  [THERMOSTAT_PRESET.ECO]: 'eco',
  [THERMOSTAT_PRESET.NIGHT]: 'night',
  [THERMOSTAT_PRESET.COMFORT]: 'comfort',
};
const PRESET_VALUE_BY_NAME = Object.entries(PRESET_NAME_BY_VALUE).reduce(
  (acc, [value, name]) => ({ ...acc, [name]: Number(value) }),
  {},
);

/**
 * @description The preset name for an enum value, or null when the value names
 * no preset — a feature carrying a value written before a preset was removed,
 * or never written at all.
 * @param {number|string|null} value - The feature's last_value.
 * @returns {string|null} The preset name.
 * @example
 * presetName(5); // 'comfort'
 */
function presetName(value) {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  return PRESET_NAME_BY_VALUE[Number(value)] || null;
}

/**
 * @description The enum value for a preset name, or null for an unknown name.
 * `off` is deliberately not one: stopping is a mode.
 * @param {string|null} name - The preset name.
 * @returns {number|null} The THERMOSTAT_PRESET value.
 * @example
 * presetValue('comfort'); // 5
 */
function presetValue(name) {
  if (!name) {
    return null;
  }
  const value = PRESET_VALUE_BY_NAME[name];
  return value === undefined ? null : value;
}

/**
 * @description The active-preset value for what is in force: a preset name, or
 * `off` for a stopped thermostat. Null for `schedule`, which is never in force —
 * one of its points is — and for an unknown name.
 * @param {string|null} name - The preset in force, or `off`.
 * @returns {number|null} The THERMOSTAT_ACTIVE_PRESET value.
 * @example
 * activePresetValue('off'); // 0
 */
function activePresetValue(name) {
  if (name === 'off') {
    return THERMOSTAT_ACTIVE_PRESET.OFF;
  }
  if (name === 'schedule') {
    return null;
  }
  // The other values are THERMOSTAT_PRESET's own, by construction.
  return presetValue(name);
}

/**
 * @description Find one of a thermostat's own features by type.
 * Resolved by category and type rather than by index: feature order is not a
 * contract, and a thermostat now carries several features.
 * @param {object} device - The thermostat device.
 * @param {string} type - A DEVICE_FEATURE_TYPES.THERMOSTAT value.
 * @returns {object|null} The feature, or null when the device has none.
 * @example
 * getFeature(device, DEVICE_FEATURE_TYPES.THERMOSTAT.PRESET);
 */
function getFeature(device, type) {
  if (!device || !Array.isArray(device.features)) {
    return null;
  }
  return (
    device.features.find(
      (feature) => feature.category === DEVICE_FEATURE_CATEGORIES.THERMOSTAT && feature.type === type,
    ) || null
  );
}

/**
 * @description The preset a thermostat currently carries, as a name.
 * @param {object} device - The thermostat device.
 * @returns {string|null} The preset name, or null when it carries none.
 * @example
 * getPreset(device); // 'comfort'
 */
function getPreset(device) {
  const feature = getFeature(device, DEVICE_FEATURE_TYPES.THERMOSTAT.PRESET);
  return feature ? presetName(feature.last_value) : null;
}

/**
 * @description Whether the thermostat has been stopped by hand: its mode feature
 * reads OFF.
 *
 * A stop is not a preset with a low setpoint, it is the machine switched off, so
 * it outranks the programme: without this the regulation pass triggered by the
 * stop itself would resolve the schedule's preset and start the heating again
 * within seconds. It holds until a mode is written back.
 * @param {object} device - The thermostat device.
 * @returns {boolean} True when the thermostat is stopped.
 * @example
 * isStopped(device);
 */
function isStopped(device) {
  const feature = getFeature(device, DEVICE_FEATURE_TYPES.THERMOSTAT.MODE);
  // A mode that was never written carries null, and `Number(null)` is 0 — which
  // is OFF. Checking the value is there before comparing it is what keeps a
  // thermostat whose mode feature has never been set from reading as stopped.
  if (!feature || feature.last_value === null || feature.last_value === undefined) {
    return false;
  }
  return Number(feature.last_value) === THERMOSTAT_MODE.OFF;
}

/**
 * @description Whether a feature already carries a value. A feature never written
 * carries null, and `Number(null)` is 0 — which is `schedule` on the preset and
 * idle on the operating state — so comparing without checking it first skipped
 * the very first write of those values.
 * @param {object} feature - The feature.
 * @param {number} value - The value about to be written.
 * @returns {boolean} True when the feature already holds that value.
 * @example
 * alreadyHolds(presetFeature, THERMOSTAT_PRESET.SCHEDULE);
 */
function alreadyHolds(feature, value) {
  return feature.last_value !== null && feature.last_value !== undefined && Number(feature.last_value) === value;
}

/**
 * @description Whether a thermostat's stop is one this service made when the
 * thermostat was left on a programme's Off point, rather than a person's.
 * @param {object} device - The thermostat device.
 * @returns {boolean} True when the stop was the programme's.
 * @example
 * isScheduleStop(device);
 */
function isScheduleStop(device) {
  const params = (device && device.params) || [];
  return params.some((param) => param.name === SCHEDULE_STOP_PARAM && param.value === 'true');
}

/**
 * @description When a stop made on the unit itself ends, or null when the stop
 * is not one, or is kept until someone starts the thermostat again.
 * @param {object} device - The thermostat device.
 * @returns {number|null} The timestamp the stop ends at, or null.
 * @example
 * getRemoteStopUntil(device);
 */
function getRemoteStopUntil(device) {
  const params = (device && device.params) || [];
  const param = params.find((candidate) => candidate.name === REMOTE_STOP_UNTIL_PARAM);
  const until = param && param.value ? Number(param.value) : null;
  return Number.isFinite(until) ? until : null;
}

/**
 * @description Whether the thermostat was stopped from its unit (stopFromUnit),
 * with or without an end: only such a stop is the remote's to lift when the
 * unit is switched back on. A stop made from Gladys carries no mark.
 * @param {object} device - The thermostat device.
 * @returns {boolean} True when the stop came from the unit.
 * @example
 * isRemoteStop(device);
 */
function isRemoteStop(device) {
  const params = (device && device.params) || [];
  return params.some((param) => param.name === REMOTE_STOP_UNTIL_PARAM && !!param.value);
}

/**
 * @description Whether the thermostat was stopped from its pilot-wire module
 * (MODULE_STOP_PARAM).
 * @param {object} device - The thermostat device, params included.
 * @returns {boolean} True when the stop was pressed on the module.
 * @example
 * isModuleStop(device);
 */
function isModuleStop(device) {
  const params = (device && device.params) || [];
  return params.some((param) => param.name === MODULE_STOP_PARAM && param.value === 'true');
}

/**
 * @description The devices of a thermostat switched off by hand, as stored:
 * some may have ended their rest, or no longer be driven (devicesAside).
 * @param {object} device - The thermostat device, params included.
 * @returns {Map<string, number|null>} The end of the rest of each, by selector.
 * @example
 * getDevicesOff(device).get('heater-2-order'); // 1700000000000
 */
function getDevicesOff(device) {
  const param = device.params.find((candidate) => candidate.name === DEVICES_OFF_PARAM);
  return parseDevicesOff(param && param.value);
}

/**
 * @description Whether a virtual thermostat last said it was running.
 * @param {object} device - The thermostat device.
 * @returns {boolean} True when its operating state reads heating or cooling.
 * @example
 * isRunning(device);
 */
function isRunning(device) {
  const feature = getFeature(device, DEVICE_FEATURE_TYPES.THERMOSTAT.OPERATING_STATE);
  return (
    Boolean(feature) &&
    (feature.last_value === THERMOSTAT_OPERATING_STATE.HEATING ||
      feature.last_value === THERMOSTAT_OPERATING_STATE.COOLING)
  );
}

/**
 * @description Write a preset on the thermostat's preset feature.
 * @param {object} device - The thermostat device.
 * @param {string} name - A preset name, `schedule` included.
 * @param {boolean} [force] - Broadcast even when the stored value did not move.
 * @returns {Promise<boolean>} True when the feature was written.
 * @example
 * await savePreset.call(this, device, 'comfort');
 */
async function savePreset(device, name, force = false) {
  const feature = getFeature(device, DEVICE_FEATURE_TYPES.THERMOSTAT.PRESET);
  const value = presetValue(name);
  if (!feature || value === null) {
    return false;
  }
  if (alreadyHolds(feature, value) && !force) {
    // Saving an unchanged state would emit a NEW_STATE and, through it, tell
    // every open widget to redraw for nothing. `force` is the exception: when a
    // hold ends, the widgets are displaying the held preset while the stored one
    // never moved, so they need it pushed back even though nothing changed here.
    return false;
  }
  await this.gladys.device.saveState(feature, value);
  this.gladys.event.emit(EVENTS.WEBSOCKET.SEND_ALL, {
    type: WEBSOCKET_MESSAGE_TYPES.THERMOSTAT.PRESET_UPDATED,
    payload: { device: device.selector, preset: name },
  });
  return true;
}

/**
 * @description Tell the dashboards which preset is in force, without touching the
 * preset feature. A preset resolved from the programme is not a choice the user
 * made: storing it on the feature would read as one on the next pass, and the
 * thermostat would stop following its programme for good. `schedule` stays on the
 * feature — it is the standing intention — and this says what it currently means.
 * @param {object} device - The thermostat device.
 * @param {string} name - The preset the programme resolved to.
 * @returns {void}
 * @example
 * announcePreset.call(this, device, 'eco');
 */
function announcePreset(device, name) {
  this.gladys.event.emit(EVENTS.WEBSOCKET.SEND_ALL, {
    type: WEBSOCKET_MESSAGE_TYPES.THERMOSTAT.PRESET_UPDATED,
    payload: { device: device.selector, preset: name },
  });
}

/**
 * @description Write the preset in force on the thermostat's active-preset
 * feature. Unlike the preset feature, which keeps reading `schedule` while the
 * programme runs, this one moves with every point of the programme — and,
 * written through `saveState`, it is what a scene trigger sees change. Nothing
 * is written when the value is the one already held, so the minute loop emits
 * no state, and starts no scene, until the preset in force really changes.
 * @param {object} device - The thermostat device.
 * @param {string} name - The preset in force, or `off` for a stopped thermostat.
 * @returns {Promise<void>}
 * @example
 * await saveActivePreset.call(this, device, 'comfort');
 */
async function saveActivePreset(device, name) {
  const feature = getFeature(device, DEVICE_FEATURE_TYPES.THERMOSTAT.ACTIVE_PRESET);
  const value = activePresetValue(name);
  if (!feature || value === null || alreadyHolds(feature, value)) {
    return;
  }
  // Written before the actuation on each path, and only a report: a failure
  // here must not cost the heating its switch or its setpoint.
  try {
    await this.gladys.device.saveState(feature, value);
  } catch (e) {
    logger.warn(`Thermostat: could not save the active preset of ${device.selector}: ${e.message}`);
  }
}

/**
 * @description Write the operating state of a virtual thermostat, so the house
 * can see whether it is heating without inferring it from a switch.
 * @param {object} device - The thermostat device.
 * @param {number} state - A THERMOSTAT_OPERATING_STATE value.
 * @returns {Promise<void>}
 * @example
 * await saveOperatingState.call(this, device, THERMOSTAT_OPERATING_STATE.HEATING);
 */
async function saveOperatingState(device, state) {
  const feature = getFeature(device, DEVICE_FEATURE_TYPES.THERMOSTAT.OPERATING_STATE);
  if (!feature || alreadyHolds(feature, state)) {
    return;
  }
  await this.gladys.device.saveState(feature, state);
}

/**
 * @description The manual hold armed on a thermostat, read from its params.
 * `until` is null on a permanent hold — the case of a thermostat that follows
 * no schedule, where nothing would otherwise take the setpoint back.
 * @param {object} device - The thermostat device.
 * @returns {{ setpoint: number, until: number|null }|null} The hold, or null when none is armed.
 * @example
 * getManualHold(device); // { setpoint: 21.5, until: 1700000000000 }
 */
function getManualHold(device) {
  const params = (device && device.params) || [];
  const setpointParam = params.find((param) => param.name === MANUAL_SETPOINT_PARAM);
  if (!setpointParam || setpointParam.value === '' || setpointParam.value === null) {
    return null;
  }
  const setpoint = Number(setpointParam.value);
  if (!Number.isFinite(setpoint)) {
    logger.warn(`Thermostat: ignoring a malformed manual setpoint on ${device.selector}`);
    return null;
  }
  const untilParam = params.find((param) => param.name === MANUAL_UNTIL_PARAM);
  const until = untilParam && untilParam.value ? Number(untilParam.value) : null;
  return { setpoint, until: Number.isFinite(until) ? until : null };
}

/**
 * @description Arm a manual hold on a thermostat.
 * @param {object} device - The thermostat device.
 * @param {number} setpoint - The setpoint to hold.
 * @param {number|null} until - When the hold expires, or null to hold for ever.
 * @returns {Promise<void>}
 * @example
 * await setManualHold.call(this, device, 21.5, Date.now() + 1800000);
 */
async function setManualHold(device, setpoint, until) {
  await this.gladys.device.setParam(device, MANUAL_SETPOINT_PARAM, String(setpoint));
  await this.gladys.device.setParam(device, MANUAL_UNTIL_PARAM, until === null ? '' : String(until));
  this.gladys.event.emit(EVENTS.WEBSOCKET.SEND_ALL, {
    type: WEBSOCKET_MESSAGE_TYPES.THERMOSTAT.MANUAL_MODE_UPDATED,
    payload: { device: device.selector, setpoint, until },
  });
}

/**
 * @description Clear the manual hold of a thermostat, handing it back to its
 * schedule.
 * @param {object} device - The thermostat device.
 * @returns {Promise<void>}
 * @example
 * await clearManualHold.call(this, device);
 */
async function clearManualHold(device) {
  await this.gladys.device.setParam(device, MANUAL_SETPOINT_PARAM, '');
  await this.gladys.device.setParam(device, MANUAL_UNTIL_PARAM, '');
  this.gladys.event.emit(EVENTS.WEBSOCKET.SEND_ALL, {
    type: WEBSOCKET_MESSAGE_TYPES.THERMOSTAT.MANUAL_MODE_UPDATED,
    payload: { device: device.selector, setpoint: null, until: null },
  });
}

/**
 * @description Tell every open dashboard that a thermostat's configuration
 * changed, so the widgets reload it from the device. The payload carries no
 * configuration: the device is the single store, and sending a copy here would
 * be a second one that could disagree with it.
 * @returns {undefined}
 * @example
 * thermostatHandler.broadcastConfigUpdated();
 */
function broadcastConfigUpdated() {
  this.gladys.event.emit(EVENTS.WEBSOCKET.SEND_ALL, {
    type: WEBSOCKET_MESSAGE_TYPES.THERMOSTAT.CONFIG_UPDATED,
    payload: {},
  });
}

/**
 * @description Schedule a debounced applySchedules run, so a burst of writes
 * (a preset, then a setpoint) triggers a single regulation pass a couple of
 * seconds later instead of waiting for the next minute tick.
 * @returns {undefined}
 * @example
 * thermostatHandler.triggerApplySchedules();
 */
function triggerApplySchedules() {
  const handler = this;
  // A stopped service regulates nothing: a write through its API still lands,
  // but no pass runs behind it, with no minute loop to undo what it switched.
  if (!handler.running) {
    return;
  }
  if (handler.applyTimer) {
    clearTimeout(handler.applyTimer);
  }
  handler.applyTimer = setTimeout(async () => {
    handler.applyTimer = null;
    try {
      // @ts-ignore — handler is the ThermostatHandler instance, applySchedules is on its prototype
      await handler.applySchedules();
    } catch (e) {
      logger.warn(`Thermostat: debounced applySchedules failed: ${e.message}`);
    }
  }, APPLY_DEBOUNCE_MS);
}

module.exports = {
  getDevicesOff,
  isRunning,
  DEVICES_OFF_PARAM,
  getFeature,
  isStopped,
  isScheduleStop,
  getRemoteStopUntil,
  isModuleStop,
  getPreset,
  savePreset,
  announcePreset,
  saveActivePreset,
  isRemoteStop,
  activePresetValue,
  saveOperatingState,
  getManualHold,
  setManualHold,
  clearManualHold,
  broadcastConfigUpdated,
  triggerApplySchedules,
  presetName,
  presetValue,
  PRESETS,
  MANUAL_SETPOINT_PARAM,
  MANUAL_UNTIL_PARAM,
  SCHEDULE_STOP_PARAM,
  REMOTE_STOP_UNTIL_PARAM,
  REMOTE_STOP_NO_END,
  MODULE_STOP_PARAM,
};

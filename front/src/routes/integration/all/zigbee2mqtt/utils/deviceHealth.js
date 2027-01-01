import { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } from '../../../../../../../server/utils/constants';

// What the list of devices tells about a Gladys device
const DEVICE_HEALTH = {
  // Zigbee2mqtt no longer knows it: it left the Zigbee network
  MISSING: 'missing',
  // nothing received from it for longer than the "time to expiry of a state" of the system settings
  SILENT: 'silent',
  // the same, from a device that speaks only when it is used (a remote, a button): it may be normal
  SILENT_REMOTE: 'silent-remote'
};

// A remote reports its buttons as an "action", only when one is pressed
const isButtonClick = feature =>
  feature.category === DEVICE_FEATURE_CATEGORIES.BUTTON && feature.type === DEVICE_FEATURE_TYPES.BUTTON.CLICK;

// What a remote tells with its buttons: its battery and the quality of its link
const REMOTE_COMPANION_CATEGORIES = [
  DEVICE_FEATURE_CATEGORIES.BATTERY,
  DEVICE_FEATURE_CATEGORIES.BATTERY_LOW,
  DEVICE_FEATURE_CATEGORIES.SIGNAL
];

// A device with buttons that reported nothing else: a device that also measures (a sensor, a plug
// with an action) reports on its own, so its silence is not the one of a remote left unused
const isRemote = (device, heardFeatures) =>
  (device.features || []).some(isButtonClick) &&
  heardFeatures.every(feature => isButtonClick(feature) || REMOTE_COMPANION_CATEGORIES.includes(feature.category));

/**
 * @description Tells whether a Gladys device is still in Zigbee2mqtt and still speaks.
 * @param {object} device - The Gladys device, as the device list returns it (its features tell
 * `last_value_changed` and `last_value_is_too_old`).
 * @param {object} [z2mExternalIds] - The external ids of the devices Zigbee2mqtt knows, as keys;
 * undefined when the list is not known (see getZ2mExternalIds).
 * @returns {object|null} { status, lastSeen }, null when nothing is wrong or nothing is known.
 * @example
 * getDeviceHealth(device, { 'zigbee2mqtt:Kitchen plug': true });
 */
const getDeviceHealth = (device, z2mExternalIds) => {
  if (z2mExternalIds && !z2mExternalIds[device.external_id]) {
    return { status: DEVICE_HEALTH.MISSING };
  }
  // A feature that never received anything says nothing: a device that never spoke stays neutral
  const heardFeatures = (device.features || []).filter(feature => feature.last_value_changed);
  if (heardFeatures.length === 0 || !heardFeatures.every(feature => feature.last_value_is_too_old === true)) {
    return null;
  }
  const lastSeen = new Date(Math.max(...heardFeatures.map(feature => new Date(feature.last_value_changed).getTime())));
  return {
    status: isRemote(device, heardFeatures) ? DEVICE_HEALTH.SILENT_REMOTE : DEVICE_HEALTH.SILENT,
    lastSeen
  };
};

/**
 * @description The external ids of the devices Zigbee2mqtt knows, from the discovered devices.
 * @param {Array} discoveredDevices - The answer of /api/v1/service/zigbee2mqtt/discovered.
 * @param {number|null} [deviceCount] - The `deviceCount` of /api/v1/service/zigbee2mqtt/status: the
 * number of devices Zigbee2mqtt told, null until it told its list.
 * @returns {object|undefined} The external ids as keys; undefined when the list is not known.
 * @example
 * getZ2mExternalIds([{ external_id: 'zigbee2mqtt:Kitchen plug' }], 1);
 */
const getZ2mExternalIds = (discoveredDevices, deviceCount) => {
  // Zigbee2mqtt did not tell its list yet (or the status could not be read)
  if (typeof deviceCount !== 'number' || !Array.isArray(discoveredDevices)) {
    return undefined;
  }
  // The list and the count come from the same message of Zigbee2mqtt, but from two requests.
  // Fewer devices listed than Zigbee2mqtt has: a device whose interview runs is left out of the
  // list (getDiscoveredDevices), or the list was read before Zigbee2mqtt told its devices and the
  // status after. More devices listed: the network changed between the two requests. Either way a
  // device is not told gone until both agree. An empty list with no device (deviceCount 0) agrees:
  // an empty network
  if (discoveredDevices.length !== deviceCount) {
    return undefined;
  }
  const externalIds = {};
  discoveredDevices.forEach(discovered => {
    externalIds[discovered.external_id] = true;
  });
  return externalIds;
};

export { DEVICE_HEALTH, getDeviceHealth, getZ2mExternalIds };

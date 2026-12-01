import { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } from '../../../../../../../server/utils/constants';

// What the list of devices tells about a Gladys device (docs/specs/mobile-pages/integration-devices.md, E)
const DEVICE_HEALTH = {
  // Zigbee2mqtt no longer knows it: it left the Zigbee network
  MISSING: 'missing',
  // nothing received from it for longer than the "time to expiry of a state" of the system settings
  SILENT: 'silent',
  // the same, from a device that speaks only when it is used (a remote, a button): it may be normal
  SILENT_REMOTE: 'silent-remote'
};

// A remote reports its buttons as an "action", only when one is pressed
const isRemote = device =>
  (device.features || []).some(
    feature =>
      feature.category === DEVICE_FEATURE_CATEGORIES.BUTTON && feature.type === DEVICE_FEATURE_TYPES.BUTTON.CLICK
  );

/**
 * @description Tells whether a Gladys device is still in Zigbee2mqtt and still speaks.
 * @param {object} device - The Gladys device, as the device list returns it (its features tell
 * `last_value_changed` and `last_value_is_too_old`).
 * @param {object} [z2mExternalIds] - The external ids of the devices Zigbee2mqtt knows, as keys;
 * undefined when Gladys did not get the list (Zigbee2mqtt did not answer yet).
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
    status: isRemote(device) ? DEVICE_HEALTH.SILENT_REMOTE : DEVICE_HEALTH.SILENT,
    lastSeen
  };
};

/**
 * @description The external ids of the devices Zigbee2mqtt knows, from the discovered devices.
 * @param {Array} discoveredDevices - The answer of /api/v1/service/zigbee2mqtt/discovered.
 * @returns {object|undefined} The external ids as keys; undefined when the list is empty: Gladys
 * gets it from Zigbee2mqtt once it answers, so an empty list cannot tell a device is gone.
 * @example
 * getZ2mExternalIds([{ external_id: 'zigbee2mqtt:Kitchen plug' }]);
 */
const getZ2mExternalIds = discoveredDevices => {
  if (!Array.isArray(discoveredDevices) || discoveredDevices.length === 0) {
    return undefined;
  }
  const externalIds = {};
  discoveredDevices.forEach(discovered => {
    externalIds[discovered.external_id] = true;
  });
  return externalIds;
};

export { DEVICE_HEALTH, getDeviceHealth, getZ2mExternalIds };

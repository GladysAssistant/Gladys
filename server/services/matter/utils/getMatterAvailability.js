const { MATTER_NODE_STATUS, MATTER_NODE_UNAVAILABLE_GRACE_MS, MATTER_UNAVAILABLE_REASONS } = require('./constants');

/**
 * @description The end of the grace delay of a node whose status changes, during which a node lost
 * stays available, so that a renewed subscription or a short glitch does not make its devices blink
 * "unavailable". It starts when a connected node starts reconnecting, and keeps running when
 * matter.js then waits for the address of the node (Reconnecting → WaitingForDeviceDiscovery: the
 * mDNS record expired during a reboot or a Wi-Fi roaming). A node which starts reconnecting
 * (matter.js creates every node in that state) or comes back from an outage has none: it is
 * unavailable until it answers.
 * @param {string} status - The new status of the node.
 * @param {object} [previous] - Its status before, if any: { status, available, graceDeadline }.
 * @param {Date} now - The time of the change.
 * @returns {Date|null} The end of the grace delay, or null when the node has none.
 * @example
 * getGraceDeadline('reconnecting', { status: 'connected', available: true }, new Date());
 */
function getGraceDeadline(status, previous, now) {
  if (!previous || !previous.available) {
    return null;
  }
  if (status === MATTER_NODE_STATUS.RECONNECTING && previous.status === MATTER_NODE_STATUS.CONNECTED) {
    return new Date(now.getTime() + MATTER_NODE_UNAVAILABLE_GRACE_MS);
  }
  if (status === MATTER_NODE_STATUS.WAITING_FOR_DISCOVERY && previous.graceDeadline) {
    return previous.graceDeadline;
  }
  return null;
}

/**
 * @description Tells if a device path is a bridged device path or one of its children.
 * @param {string} devicePath - The path of the device (e.g. "1:child_endpoint:3").
 * @param {string} bridgedPath - The path of the bridged device.
 * @returns {boolean} True when the device belongs to the bridged device.
 * @example
 * isDevicePathUnder('1:child_endpoint:3', '1:child_endpoint:3'); // true
 */
function isDevicePathUnder(devicePath, bridgedPath) {
  return devicePath === bridgedPath || devicePath.startsWith(`${bridgedPath}:`);
}

/**
 * @description The availability of a Matter device: unavailable when its node is offline, or when the
 * bridge reports the bridged device it belongs to as unreachable.
 * @param {boolean} nodeAvailable - Whether the node is available.
 * @param {Array<string>} unreachableDevicePaths - The paths of the unreachable bridged devices of the node.
 * @param {string} devicePath - The path of the device.
 * @returns {object} Whether the device is available, and the reason when it is not (null otherwise).
 * @example
 * getMatterAvailability(true, ['1:child_endpoint:3'], '1:child_endpoint:3');
 * // { available: false, reason: 'bridged-unreachable' }
 */
function getMatterAvailability(nodeAvailable, unreachableDevicePaths, devicePath) {
  if (!nodeAvailable) {
    return { available: false, reason: MATTER_UNAVAILABLE_REASONS.NODE_OFFLINE };
  }
  if (unreachableDevicePaths.some((bridgedPath) => isDevicePathUnder(devicePath, bridgedPath))) {
    return { available: false, reason: MATTER_UNAVAILABLE_REASONS.BRIDGED_UNREACHABLE };
  }
  return { available: true, reason: null };
}

/**
 * @description Splits the external_id of a Matter device or feature.
 * @param {string} externalId - The external_id (matter:<nodeId>:<devicePath>[:<clusterId>...]).
 * @returns {object} The node ID and the device path, as strings.
 * @example
 * parseMatterExternalId('matter:12:1:child_endpoint:3'); // { nodeId: '12', devicePath: '1:child_endpoint:3' }
 */
function parseMatterExternalId(externalId) {
  const [, nodeId, ...devicePath] = externalId.split(':');
  return { nodeId, devicePath: devicePath.join(':') };
}

/**
 * @description Splits the external_id of a Matter feature: the path of its endpoint is the first
 * endpoint number, followed by a `child_endpoint:<number>` pair per level; the cluster comes next.
 * A Gladys device groups the endpoints of a product, so the endpoint of a feature is read from
 * the feature, not from its device (docs/names-and-nodes.md, A.4).
 * @param {string} externalId - The external_id (matter:<nodeId>:<devicePath>:<clusterId>[:<suffix>]).
 * @returns {object} The node ID and the path of the endpoint of the feature, as strings.
 * @example
 * parseMatterFeatureExternalId('matter:12:1:child_endpoint:3:6'); // { nodeId: '12', devicePath: '1:child_endpoint:3' }
 */
function parseMatterFeatureExternalId(externalId) {
  const [, nodeId, firstEndpoint, ...rest] = externalId.split(':');
  const devicePath = [firstEndpoint];
  for (let i = 0; rest[i] === 'child_endpoint'; i += 2) {
    devicePath.push(rest[i], rest[i + 1]);
  }
  return { nodeId, devicePath: devicePath.join(':') };
}

module.exports = {
  getGraceDeadline,
  isDevicePathUnder,
  getMatterAvailability,
  parseMatterExternalId,
  parseMatterFeatureExternalId,
};

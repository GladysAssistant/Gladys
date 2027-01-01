/**
 * The role of a Matter endpoint, read from its device types, used to give the Gladys device built
 * from it a readable default name ("Plug – Outlet 2", "Sensor – Humidity"). The front translates the
 * role key (integration.matter.roles.<key>). Utility device types (root node, bridged node,
 * aggregator, power source) carry no role.
 */
const MATTER_ENDPOINT_ROLES_BY_DEVICE_TYPE = {
  0x000a: 'lock',
  0x000f: 'button',
  0x0015: 'contact',
  0x002b: 'fan',
  0x002c: 'airQuality',
  0x002d: 'airPurifier',
  0x0041: 'freeze',
  0x0043: 'leak',
  0x0044: 'rain',
  0x0072: 'airConditioner',
  0x0074: 'vacuum',
  0x0100: 'light',
  0x0101: 'light',
  0x010a: 'outlet',
  0x010b: 'outlet',
  0x010c: 'light',
  0x010d: 'light',
  0x010f: 'outlet',
  0x0103: 'switch',
  0x0104: 'switch',
  0x0105: 'switch',
  0x0106: 'illuminance',
  0x0107: 'occupancy',
  0x0110: 'outlet',
  0x0202: 'cover',
  0x0301: 'thermostat',
  0x0302: 'temperature',
  0x0307: 'humidity',
  0x0510: 'energy',
};

// Roles which only name an endpoint that declares nothing more specific (a plug endpoint also declaring
// an electrical sensor is an outlet)
const SECONDARY_ROLES = ['energy'];

// The device type of the endpoint of a bridge under which the bridged devices are
const AGGREGATOR_DEVICE_TYPE = 0x000e;

/**
 * @description The codes of the device types a Matter endpoint declares.
 * @param {object} device - The Matter endpoint.
 * @returns {Array<number>} The device type codes, empty when the endpoint declares none.
 * @example
 * getDeviceTypeCodes(device); // [0x0013, 0x0100]
 */
function getDeviceTypeCodes(device) {
  const deviceTypes = device && typeof device.getDeviceTypes === 'function' ? device.getDeviceTypes() : undefined;
  if (!Array.isArray(deviceTypes)) {
    return [];
  }
  return deviceTypes.filter(Boolean).map((deviceType) => deviceType.code);
}

/**
 * @description Tells if a Matter endpoint is the aggregator of a bridge: each of its children is a
 * bridged device.
 * @param {object} device - The Matter endpoint.
 * @returns {boolean} True for an aggregator.
 * @example
 * isAggregatorEndpoint(device); // true
 */
function isAggregatorEndpoint(device) {
  return getDeviceTypeCodes(device).includes(AGGREGATOR_DEVICE_TYPE);
}

/**
 * @description The role of a Matter endpoint, from the device types it declares.
 * @param {object} device - The Matter endpoint.
 * @returns {string|null} The role key, or null when no declared device type has a role.
 * @example
 * getEndpointRole(device); // 'outlet'
 */
function getEndpointRole(device) {
  const roles = getDeviceTypeCodes(device)
    .map((code) => MATTER_ENDPOINT_ROLES_BY_DEVICE_TYPE[code])
    .filter(Boolean);
  const primaryRole = roles.find((role) => !SECONDARY_ROLES.includes(role));
  return primaryRole || roles[0] || null;
}

module.exports = {
  MATTER_ENDPOINT_ROLES_BY_DEVICE_TYPE,
  getEndpointRole,
  isAggregatorEndpoint,
};

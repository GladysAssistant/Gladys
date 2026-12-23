const Promise = require('bluebird');

const db = require('../../models');
const { isTooMuchStatesError } = require('../device/device.destroy');

/**
 * @description Delete every device of an external integration, one after the other. A device
 * with too many states to be deleted at once is not an error: its history is purged in the
 * background, then it is deleted (device.destroyAfterStatesPurge.js), and its id is returned so
 * that the caller can wait for it.
 * @param {object} service - The external integration service.
 * @returns {Promise<Array<string>>} Resolve with the ids of the devices deleted in the background.
 * @example
 * const devicesDeletedInBackground = await gladys.externalIntegration.destroyDevices(service);
 */
async function destroyDevices(service) {
  const devices = await db.Device.findAll({ where: { service_id: service.id }, attributes: ['id', 'selector'] });
  const devicesDeletedInBackground = [];
  await Promise.each(devices, async (device) => {
    try {
      await this.device.destroy(device.selector);
    } catch (e) {
      if (!isTooMuchStatesError(e)) {
        throw e;
      }
      devicesDeletedInBackground.push(device.id);
    }
  });
  return devicesDeletedInBackground;
}

module.exports = {
  destroyDevices,
};

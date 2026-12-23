const Promise = require('bluebird');

const db = require('../../models');
const logger = require('../../utils/logger');
const { UNINSTALL_MAX_DEVICES_DELETION_ROUNDS } = require('./constants');

/**
 * @description End of an uninstall whose devices with a long history are deleted in the
 * background (see uninstall): wait for those deletions, delete the devices still there (a
 * deletion that failed is tried again, a limited number of times), then remove the t_service
 * row and the images. The integration stays hidden meanwhile, and is shown again, stopped,
 * when its devices cannot all be deleted: uninstalling it again goes on where this one
 * stopped. Called without being awaited, so it never rejects.
 * @param {object} service - The external integration service.
 * @param {Array<string>} deviceIds - Ids of the devices deleted in the background. No other one
 * can appear: a device cannot be saved in an integration being uninstalled.
 * @returns {Promise} Resolve when the uninstall is finished, or when it gave up.
 * @example
 * gladys.externalIntegration.finishUninstall(service, ['c0f20b0c-1eca-4b6e-9a9b-1e2f6e2b0b1a']);
 */
async function finishUninstall(service, deviceIds) {
  const waitThenDestroyDevices = async (round) => {
    // first, and without reading the database before: whatever fails next, no deletion is
    // under way when the integration is shown again
    await Promise.all(deviceIds.map((deviceId) => this.device.waitForBackgroundDeletion(deviceId)));
    // checked before deleting again: past the last round, a new background deletion
    // would go on with nobody left to remove the row after it
    const numberOfDevicesLeft = await db.Device.count({ where: { service_id: service.id } });
    if (numberOfDevicesLeft === 0) {
      return;
    }
    if (round >= UNINSTALL_MAX_DEVICES_DELETION_ROUNDS) {
      throw new Error(`${numberOfDevicesLeft} device(s) could not be deleted`);
    }
    try {
      await this.destroyDevices(service);
    } catch (e) {
      // not the end: other devices of this round may be deleted in the background by now,
      // and the integration must not be shown again before those deletions are over
      logger.warn(`Uninstall of integration ${service.selector}: unable to delete a device`, e);
    }
    await waitThenDestroyDevices(round + 1);
  };
  try {
    await waitThenDestroyDevices(1);
    await this.removeServiceRow(service);
    logger.info(`Integration ${service.selector} uninstalled, its devices deleted in the background`);
  } catch (e) {
    logger.error(`Unable to finish the uninstall of integration ${service.selector}, it is left stopped`, e);
    this.cancelUninstall(service);
  }
}

module.exports = {
  finishUninstall,
};

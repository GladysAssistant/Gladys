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
 * @returns {Promise} Resolve when the uninstall is finished, or when it gave up.
 * @example
 * gladys.externalIntegration.finishUninstall(service);
 */
async function finishUninstall(service) {
  const waitThenDestroyDevices = async (round) => {
    const devices = await db.Device.findAll({ where: { service_id: service.id }, attributes: ['id'] });
    await Promise.all(devices.map((device) => this.device.waitForBackgroundDeletion(device.id)));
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
  } finally {
    // it is left stopped: a start under way when it was uninstalled may have armed a timer since
    this.clearTimers(service.id);
    this.uninstallsInProgress.delete(service.id);
  }
}

module.exports = {
  finishUninstall,
};

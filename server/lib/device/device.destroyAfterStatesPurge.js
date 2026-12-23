const logger = require('../../utils/logger');

/**
 * @description Delete in the background a device which has too many states to be deleted at
 * once: its states are purged, then the device is deleted, in one job visible on the jobs
 * page (see device.purgeStatesThenDestroy.js). Called by `destroy` without being awaited, so
 * it never rejects.
 * @param {object} device - The device to delete.
 * @param {number} statesCount - The number of states the device had when its deletion was asked.
 * @returns {Promise} Resolve when the device is deleted, or when its deletion failed.
 * @example
 * device.destroyAfterStatesPurge(device, 12000);
 */
async function destroyAfterStatesPurge(device, statesCount) {
  // Two requests that both counted the states before either scheduled the deletion: the first
  // one owns it, the second one only gets the same answer
  if (this.devicesBeingDestroyed.has(device.id)) {
    return;
  }
  // The deletion is bound to the device the user asked to delete: its id, and the
  // external_id it had then. A device re-paired in place keeps its id but not its
  // external_id, and must not be deleted hours later.
  const deletion = {
    id: device.id,
    selector: device.selector,
    external_id: device.external_id,
    name: device.name,
    statesCount,
  };
  this.devicesBeingDestroyed.set(device.id, deletion);
  const run = async () => {
    try {
      await this.purgeStatesThenDestroy(deletion);
    } catch (e) {
      // the job of the deletion is marked as failed, with this error
      logger.error(`Unable to delete device ${device.selector} after the purge of its states`, e);
    } finally {
      this.devicesBeingDestroyed.delete(device.id);
      this.backgroundDeletions.delete(device.id);
    }
  };
  // kept so that a caller can wait for the end of the deletion (device.waitForBackgroundDeletion.js)
  const deletionDone = run();
  this.backgroundDeletions.set(device.id, deletionDone);
  await deletionDone;
}

module.exports = {
  destroyAfterStatesPurge,
};

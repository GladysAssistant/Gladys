/**
 * @description Wait for the end of the background deletion of a device (see
 * device.destroyAfterStatesPurge.js), whatever its outcome: the device is deleted, or its
 * deletion failed and it is still there. Resolve right away when no background deletion of
 * this device is running. Never rejects.
 * @param {string} deviceId - Id of the device.
 * @returns {Promise} Resolve when no background deletion of this device is running anymore.
 * @example
 * await device.waitForBackgroundDeletion('c0f20b0c-1eca-4b6e-9a9b-1e2f6e2b0b1a');
 */
async function waitForBackgroundDeletion(deviceId) {
  await this.backgroundDeletions.get(deviceId);
}

module.exports = {
  waitForBackgroundDeletion,
};

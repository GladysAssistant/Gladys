const { ConflictError } = require('../../utils/coreErrors');

/**
 * @description Refuse to save a device in an integration whose uninstall waits for the
 * background deletion of its last devices: the device would be deleted with them, and its
 * history too.
 * @param {string} [serviceId] - The id of the service the device is saved in.
 * @example
 * gladys.externalIntegration.checkNotBeingUninstalled('9a4e1c2b-3d5f-4a6b-8c7d-0e1f2a3b4c5d');
 */
function checkNotBeingUninstalled(serviceId) {
  if (this.uninstallsInProgress.has(serviceId)) {
    throw new ConflictError('EXTERNAL_INTEGRATION_UNINSTALL_IN_PROGRESS');
  }
}

module.exports = {
  checkNotBeingUninstalled,
};

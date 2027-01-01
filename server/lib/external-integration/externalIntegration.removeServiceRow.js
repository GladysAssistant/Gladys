const db = require('../../models');

/**
 * @description Last step of an uninstall, once the devices of the integration are deleted:
 * the t_service row, the AI provider selection if it was this integration, and the Docker
 * images that were pulled for it and are not shared with another integration.
 * @param {object} service - The external integration service.
 * @returns {Promise} Resolve when the row and the images are removed.
 * @example
 * await gladys.externalIntegration.removeServiceRow(service);
 */
async function removeServiceRow(service) {
  await db.Service.destroy({ where: { id: service.id } });
  // a start under way when the integration was uninstalled may have armed a timer since
  this.clearTimers(service.id);
  // nothing left to hide, nor to show again if what follows fails (see cancelUninstall)
  this.uninstallsInProgress.delete(service.id);
  // uninstalling the selected AI provider silently returns the instance to
  // the Gladys Plus default. Run after the row deletion: a selection written
  // while this uninstall was running (setAiProvider validated the row before
  // it went) is caught here, and one written after it is rolled back by
  // setAiProvider's own re-check of the row — both interleavings end on
  // Gladys Plus
  await this.clearAiProviderSelection(service);
  // last, once the row is gone: the in-use check reads the DB, so running it
  // before the destroy would find this very integration and spare its images
  await this.removeImages([
    service.docker_image,
    ...this.getManifestContainers(service).map((entry) => entry.docker_image),
  ]);
}

module.exports = {
  removeServiceRow,
};

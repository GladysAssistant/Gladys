const db = require('../../models');
const { SYSTEM_VARIABLE_NAMES } = require('../../utils/constants');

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
  // uninstalling the selected AI provider silently returns the instance to
  // the Gladys Plus default: no dangling selector in the variable. Run
  // after the row deletion: a selection written while this uninstall was
  // running (setAiProvider validated the row before it went) is caught
  // here, and one written after it is rolled back by setAiProvider's own
  // re-check of the row — both interleavings end on Gladys Plus. No read
  // first: a single conditional DELETE on this selector, so a selection of
  // another provider is never cleared, even one written while this cleanup
  // runs
  await db.Variable.destroy({
    where: { name: SYSTEM_VARIABLE_NAMES.AI_PROVIDER, value: service.selector, service_id: null, user_id: null },
  });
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

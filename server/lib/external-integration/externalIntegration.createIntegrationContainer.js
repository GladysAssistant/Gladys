const db = require('../../models');
const logger = require('../../utils/logger');
const { NotFoundError } = require('../../utils/coreErrors');
const { generateIntegrationToken } = require('../../utils/integrationToken');

/**
 * @description (Re)create the container of an external integration. The
 * previous container, if any, is destroyed; token_version is incremented and
 * a fresh integration JWT is injected in Env, which instantly invalidates
 * every previous token of this integration.
 * @param {object} service - The external integration service (plain object).
 * @returns {Promise<object>} Resolve with the created container.
 * @example
 * const container = await gladys.externalIntegration.createIntegrationContainer(service);
 */
async function createIntegrationContainer(service) {
  if (service.container_id) {
    try {
      await this.system.removeContainer(service.container_id, { force: true });
    } catch (e) {
      logger.warn(`Unable to remove previous container of integration ${service.selector}`, e);
    }
  }
  const tokenVersion = service.token_version + 1;
  const integrationToken = generateIntegrationToken(service.id, tokenVersion, this.jwtSecret);
  const descriptor = await this.buildContainerDescriptor(service, integrationToken);
  await this.ensureDataFolder(service);
  const container = await this.system.createContainer(descriptor);
  // multi-container integration: the main container is connected to BOTH
  // networks (its private one + gladys-integrations); the sub-containers
  // never join gladys-integrations (no token, no host API access)
  if (this.getManifestContainers(service).length > 0) {
    const privateNetworkName = await this.ensurePrivateNetwork(service);
    await this.system.connectToNetwork(privateNetworkName, container.id);
  }
  // Only if the version is still the one read before the creation, in a single write: an
  // uninstall during the creation has revoked it, or has even removed the row. This container
  // would be left behind, with a token of the very version published by the uninstall.
  const [updatedCount] = await db.Service.update(
    { token_version: tokenVersion, container_id: container.id },
    { where: { id: service.id, token_version: service.token_version } },
  );
  if (updatedCount === 0) {
    try {
      await this.system.removeContainer(container.id, { force: true });
    } catch (e) {
      logger.warn(`Unable to remove the container of the uninstalled integration ${service.selector}`, e);
    }
    throw new NotFoundError('EXTERNAL_INTEGRATION_NOT_FOUND');
  }
  return container;
}

module.exports = {
  createIntegrationContainer,
};

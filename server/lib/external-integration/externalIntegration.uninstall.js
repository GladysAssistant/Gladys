const fs = require('fs');

const db = require('../../models');
const logger = require('../../utils/logger');
const { SERVICE_STATUS, SYSTEM_VARIABLE_NAMES } = require('../../utils/constants');

/**
 * @description Uninstall an external integration. Removes everything:
 * container, sub-containers and their private network, data folder,
 * devices, config variables, the t_service row, and finally the Docker images
 * that were pulled for it and are not shared with another integration. There is no
 * "keep the devices" option: t_device.service_id is a mandatory FK and
 * orphan devices don't exist in the model — the user gets everything back
 * through Discovery on reinstall.
 * From the start, the integration is gone for the user: hidden, stopped, and without
 * access to Gladys. If the uninstall fails, it is shown again, stopped.
 * A device with too many states to be deleted at once has its history purged in the
 * background (device.destroyAfterStatesPurge.js): the uninstall then resolves right away,
 * and the t_service row goes once those devices are deleted (finishUninstall) — never
 * before, or the FK cascade would delete them without their history, which lives in DuckDB.
 * @param {string} selector - The selector of the external integration.
 * @returns {Promise} Resolve when the integration is removed, or when only the background
 * deletion of its devices with a long history is left.
 * @example
 * await gladys.externalIntegration.uninstall('ext-dev-my-integration');
 */
async function uninstall(selector) {
  const service = await this.getBySelector(selector);
  // First, and without any await in between: nothing can start the integration, connect it
  // or add a device to it anymore, while its container and its devices are removed
  this.uninstallsInProgress.add(service.id);
  this.clearTimers(service.id);
  this.abortImagePull(service.id);
  const connection = this.connections.get(service.id);
  if (connection) {
    try {
      connection.terminate();
    } catch (e) {
      logger.debug(e);
    }
    this.connections.delete(service.id);
  }
  this.stateManager.deleteState('service', service.name);
  this.stateManager.deleteState('serviceById', service.id);
  try {
    // The tokens issued so far are revoked. It also tells a start or an update under way that
    // the container it is creating is not wanted anymore (see createIntegrationContainer)
    await db.Service.update(
      { token_version: db.sequelize.literal('token_version + 1') },
      { where: { id: service.id } },
    );
    // Stopped: neither the health check nor the next start of Gladys brings it back while its
    // last devices are deleted. If Gladys restarts before the end, the integration is left
    // stopped, and uninstalling it again finishes the job.
    await this.saveStatus(service, SERVICE_STATUS.STOPPED);
    // now, not with the row: the assistant would fail until the devices are deleted
    await this.clearAiProviderSelection(service);
    // uninstalling the selected TTS provider returns the instance to the Gladys
    // Plus default: no dangling selector in the system variable failing every
    // announcement until an admin notices (capabilities/tts-type.md)
    const selectedTtsProvider = await this.variable.getValue(SYSTEM_VARIABLE_NAMES.TTS_ACTIVE_PROVIDER);
    if (selectedTtsProvider === service.name) {
      await this.variable.destroy(SYSTEM_VARIABLE_NAMES.TTS_ACTIVE_PROVIDER);
    }
    // read again: a start or an update may have replaced the container right before the revocation
    const { container_id: containerId } = await db.Service.findOne({
      where: { id: service.id },
      attributes: ['container_id'],
    });
    if (containerId) {
      try {
        await this.system.removeContainer(containerId, { force: true });
      } catch (e) {
        logger.warn(`Unable to remove container of integration ${selector}`, e);
      }
    }
    try {
      await this.removeSubContainers(service);
    } catch (e) {
      logger.warn(`Unable to remove sub-containers of integration ${selector}`, e);
    }
    // the data folder goes too (sub-container volumes, /data of the main
    // container): uninstall leaves nothing behind
    try {
      const { basePathOnContainer } = await this.system.getGladysBasePath();
      await fs.promises.rm(`${basePathOnContainer}/external-integrations/${service.selector}`, {
        recursive: true,
        force: true,
      });
    } catch (e) {
      logger.warn(`Unable to remove data folder of integration ${selector}`, e);
    }
    const devicesDeletedInBackground = await this.destroyDevices(service);
    // Calendars of a calendar-type integration are removed explicitly (all
    // users), never left to the service_id FK cascade (capabilities/calendar-type.md) —
    // and their viewers are notified, or a shared calendar would stay
    // displayed on other users' calendar views until a manual refresh.
    const calendars = await db.Calendar.findAll({
      where: { service_id: service.id },
      attributes: ['selector', 'shared', 'user_id'],
    });
    await db.Calendar.destroy({ where: { service_id: service.id } });
    // partitioned by prior visibility, per owner: broadcasting a user's whole
    // set as soon as one calendar is shared would leak the selectors of their
    // private calendars to every connected user
    const calendarsByUser = new Map();
    calendars.forEach((calendar) => {
      calendarsByUser.set(calendar.user_id, [...(calendarsByUser.get(calendar.user_id) || []), calendar]);
    });
    calendarsByUser.forEach((userCalendars, userId) => this.notifyCalendarsUpdated(userId, userCalendars));
    await db.Variable.destroy({ where: { service_id: service.id } });
    this.discoveredDevices.delete(service.id);
    this.connectionStatuses.delete(service.id);
    this.clearWidgetCaches(service);
    this.startedAt.delete(service.id);
    this.stateRateLimits.delete(service.id);
    this.aiChatInFlight.delete(service.id);
    this.calendarWriteRateLimits.delete(service.id);
    this.networkDiscoveryActiveScanTimes.delete(service.id);
    // its contracts stay (provider_service_id nulled by the FK), its calendars are orphaned
    this.energyCalendarRefreshTimes.delete(service.id);
    const externalIdPrefix = `ext:${service.selector}:`;
    [...this.cameraImageRateLimits.keys()]
      .filter((externalId) => externalId.startsWith(externalIdPrefix))
      .forEach((externalId) => this.cameraImageRateLimits.delete(externalId));
    if (devicesDeletedInBackground.length > 0) {
      logger.info(
        `Uninstall of integration ${selector}: ${devicesDeletedInBackground.length} device(s) deleted in the background first`,
      );
      // Not awaited: purging a long history can take minutes. This function never rejects.
      this.finishUninstall(service, devicesDeletedInBackground);
      return;
    }
    await this.removeServiceRow(service);
  } catch (e) {
    this.cancelUninstall(service);
    throw e;
  }
}

module.exports = {
  uninstall,
};

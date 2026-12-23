const logger = require('../../utils/logger');
const { SERVICE_STATUS } = require('../../utils/constants');
const { ServiceNotConfiguredError } = require('../../utils/coreErrors');
const db = require('../../models');

/**
 * @public
 * @description Start one service by name.
 * @param {string} name - The name of the service.
 * @param {string} podId - ID of Gladys instance.
 * @returns {Promise<object>} Requested service.
 * @example
 * service.start('telegram');
 */
async function start(name, podId = null) {
  const getServiceInDb = () =>
    db.Service.findOne({
      where: {
        pod_id: podId,
        name,
      },
    });
  let serviceInDb = await getServiceInDb();

  const service = this.getService(name);
  if (serviceInDb && !service) {
    // nothing to start: its status is left as it is. The row of an external integration
    // outlives its uninstall while its last devices are deleted, and an ERROR written over
    // its STOPPED status would start it again with Gladys
    logger.warn(`Service ${name} is not loaded, it cannot be started`);
    return serviceInDb.get({ plain: true });
  }

  try {
    // Before starting service, set service status to loading
    let status = SERVICE_STATUS.LOADING;
    // Store service status
    serviceInDb.set({ status });
    await serviceInDb.save();

    try {
      await service.start();
      // Once service started, set service status to ready
      status = SERVICE_STATUS.RUNNING;
    } catch (e) {
      if (e instanceof ServiceNotConfiguredError) {
        // If service fails to start due to configuration error, set service status to not configured
        status = SERVICE_STATUS.RUNNING;
        logger.info(`Service ${name} is not configured, so it was not started.`);
      } else {
        // If service fails to start, set service status to error
        status = SERVICE_STATUS.ERROR;
        logger.warn(`Unable to start service ${name}`, e);
      }
    }
    if (this.getService(name)) {
      // Store service status
      serviceInDb.set({ status });
      await serviceInDb.save();
    } else {
      // an external integration uninstalled during its start: its status is not ours anymore
      serviceInDb = await getServiceInDb();
    }
  } catch (e) {
    logger.warn(`Unable to save service state`, e);
  }

  if (!serviceInDb) {
    return null;
  }

  return serviceInDb.get({ plain: true });
}

module.exports = {
  start,
};

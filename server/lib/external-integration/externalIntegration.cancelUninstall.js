/**
 * @description Show again an integration whose uninstall failed: it is listed, stopped, and
 * uninstalling it again goes on where this one failed. Nothing to do once its t_service row
 * is gone (see removeServiceRow): there is no integration left to show.
 * @param {object} service - The external integration service.
 * @example
 * gladys.externalIntegration.cancelUninstall(service);
 */
function cancelUninstall(service) {
  if (!this.uninstallsInProgress.has(service.id)) {
    return;
  }
  // a start under way when the integration was uninstalled may have armed a timer since
  this.clearTimers(service.id);
  this.registerProxyService(service);
  this.uninstallsInProgress.delete(service.id);
}

module.exports = {
  cancelUninstall,
};

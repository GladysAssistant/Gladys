const { EVENTS } = require('../../../utils/constants');

/**
 * @description Load the resources and tools exposed over MCP. Reloaded when a device is created or updated, and
 * before each MCP request (see mcp.proxy.js) so scene/room enums stay current.
 * @returns {Promise} Resolve when the resources and tools are loaded.
 * @example
 * loadSchemas()
 */
async function loadSchemas() {
  if (!this.listening) {
    this.gladys.event.on(EVENTS.DEVICE.CREATE, this.reloadCb);
    this.gladys.event.on(EVENTS.DEVICE.UPDATE, this.reloadCb);
    this.listening = true;
  }

  this.schemas = {
    resources: await this.getAllResources(),
    tools: await this.getAllTools(),
  };
}

module.exports = {
  loadSchemas,
};

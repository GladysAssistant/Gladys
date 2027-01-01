const { EVENTS } = require('../../../utils/constants');

/**
 * @description Load the resources and tools exposed over MCP. Reloaded when a device is created or updated, and
 * before each MCP request (see mcp.proxy.js) so scene/room enums stay current.
 * @returns {Promise} Resolve when the resources and tools are loaded.
 * @example
 * loadSchemas()
 */
async function loadSchemas() {
  // stopServer() bumps this generation, so a reload that was still pending
  // when the server stopped can tell that its result must not be published:
  // committing it would undo the stop and let later requests through.
  const generation = this.schemasGeneration || 0;

  if (!this.listening) {
    this.gladys.event.on(EVENTS.DEVICE.CREATE, this.reloadCb);
    this.gladys.event.on(EVENTS.DEVICE.UPDATE, this.reloadCb);
    this.listening = true;
  }

  const schemas = {
    resources: await this.getAllResources(),
    tools: await this.getAllTools(),
  };

  if ((this.schemasGeneration || 0) === generation) {
    this.schemas = schemas;
  }
}

module.exports = {
  loadSchemas,
};

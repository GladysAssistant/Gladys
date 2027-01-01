const { toolNameFromIntent } = require('./mcpToolsToChatApiFormat');
const logger = require('../../../utils/logger');

/**
 * @description Create an MCP server exposing the loaded resources and tools.
 * An MCP server can only be connected to one transport (GHSA-345p-7cg4-v4c7), so a new one is created per request.
 * @returns {object} MCP server to connect to a transport.
 * @example
 * const server = createServer();
 */
function createServer() {
  const server = new this.mcp.McpServer(
    {
      name: 'Gladys',
      title: 'Gladys',
      version: '1.0.0',
    },
    {
      capabilities: {
        resources: {},
        tools: {},
      },
    },
  );

  this.schemas.resources.forEach(({ name, uri, config, cb }) => {
    server.registerResource(name, uri, config, cb);
  });
  this.schemas.tools.forEach(({ intent, config, cb }) => {
    // A tool callback that throws must come back as a tool error, not as a
    // JSON-RPC protocol error: the MCP SDK builds the error result from
    // error.message, so an error without a message (for example
    // ServiceNotConfiguredError when an integration is not running) produces
    // a result with text: undefined, which then fails result validation.
    // Return isError with a text that always exists instead, like the AI
    // chat fallback does.
    server.registerTool(toolNameFromIntent(intent), config, async (...args) => {
      try {
        return await cb(...args);
      } catch (e) {
        // Only a string stack goes to the log, never the raw rejection:
        // an integration can reject with a plain object carrying its
        // request config (headers included), and logging that object
        // would put it in the logs verbatim.
        logger.error(
          `MCP tool ${intent} failed:`,
          typeof e?.stack === 'string' && e.stack ? e.stack : 'no stack available',
        );
        return {
          content: [
            {
              type: 'text',
              text: typeof e?.message === 'string' && e.message ? e.message : 'unknown error',
            },
          ],
          isError: true,
        };
      }
    });
  });

  return server;
}

module.exports = {
  createServer,
};

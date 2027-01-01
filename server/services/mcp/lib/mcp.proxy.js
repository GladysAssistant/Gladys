const logger = require('../../../utils/logger');

/**
 * @description Connect to MCP.
 * @param {object} req - Origin request.
 * @param {object} res - Server response.
 * @param {object} handler - MCP Handler if necessary.
 * @returns {Promise} Resolve when finished.
 * @example
 * proxy(req, res, mcpHandler);
 */
async function proxy(req, res, handler) {
  const mcpHandler = handler || this;

  const respondNotRunning = () => {
    res.json({
      success: false,
      error: 'MCP server is not running',
    });
  };

  if (mcpHandler.schemas === null) {
    respondNotRunning();
    return;
  }

  try {
    // Rebuild the schemas for every request, like the AI chat builds its
    // tools for each message: scenes, rooms (and devices, users, houses and
    // areas) created, renamed or deleted after startup must be reflected in
    // the tool enums, not only device creates/updates. A failed reload must
    // not take the MCP server down, so keep the last loaded schemas then.
    try {
      await mcpHandler.loadSchemas();
    } catch (e) {
      logger.warn('MCP: could not reload schemas, keeping the previous ones:', e);
    }

    // The server may have been stopped while the reload was pending; the
    // invalidated reload does not restore the schemas, so reject the
    // request instead of serving it until an explicit restart.
    if (mcpHandler.schemas === null) {
      respondNotRunning();
      return;
    }

    const server = mcpHandler.createServer();
    const transport = new mcpHandler.mcp.StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      ...(!handler && { enableJsonResponse: true }),
    });

    res.on('close', () => {
      transport.close();
      server.close();
    });

    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    logger.error('Error handling MCP request:', e);

    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: 'Internal server error',
        },
        id: null,
      });
    }
  }
}

module.exports = {
  proxy,
};

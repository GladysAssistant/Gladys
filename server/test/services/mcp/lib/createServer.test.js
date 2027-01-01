const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { stub, fake } = sinon;
const { createServer } = require('../../../../services/mcp/lib/createServer');
const { ServiceNotConfiguredError } = require('../../../../utils/coreErrors');
const logger = require('../../../../utils/logger');

describe('Create server', () => {
  let mcpHandler;
  let resources;
  let tools;

  beforeEach(() => {
    resources = [
      {
        name: 'resource1',
        uri: 'uri://resource1',
        config: { description: 'Resource 1' },
        cb: fake(),
      },
    ];

    tools = [
      {
        intent: 'device.turn-on-off',
        config: { description: 'Turn on/off device' },
        cb: fake(),
      },
    ];

    mcpHandler = {
      serviceId: '7056e3d4-31cc-4d2a-bbdd-128cd49755e6',
      createServer,
      schemas: { resources, tools },
      mcp: {
        McpServer: stub().callsFake(() => ({
          registerResource: fake(),
          registerTool: fake(),
        })),
      },
    };
  });

  it('should create a server exposing the loaded resources and tools', () => {
    const server = mcpHandler.createServer();

    expect(mcpHandler.mcp.McpServer.callCount).to.eq(1);
    expect(mcpHandler.mcp.McpServer.firstCall.args[0]).to.deep.equal({
      name: 'Gladys',
      title: 'Gladys',
      version: '1.0.0',
    });
    expect(mcpHandler.mcp.McpServer.firstCall.args[1]).to.deep.equal({
      capabilities: {
        resources: {},
        tools: {},
      },
    });
    expect(server).to.eq(mcpHandler.mcp.McpServer.firstCall.returnValue);

    expect(server.registerResource.callCount).to.eq(1);
    expect(server.registerResource.firstCall.args).to.deep.equal([
      'resource1',
      'uri://resource1',
      { description: 'Resource 1' },
      resources[0].cb,
    ]);

    expect(server.registerTool.callCount).to.eq(1);
    expect(server.registerTool.firstCall.args[0]).to.eq('device_turn_on_off');
    expect(server.registerTool.firstCall.args[1]).to.deep.equal({ description: 'Turn on/off device' });
    expect(server.registerTool.firstCall.args[2]).to.be.a('function');
  });

  it('should pass a successful tool result through unchanged', async () => {
    const toolResult = { content: [{ type: 'text', text: 'device.turn-on-off command sent' }] };
    tools[0].cb = stub().resolves(toolResult);

    const server = mcpHandler.createServer();
    const registeredCb = server.registerTool.firstCall.args[2];
    const result = await registeredCb({ action: 'on', device: 'Lampe Salon' });

    expect(tools[0].cb.callCount).to.eq(1);
    expect(tools[0].cb.firstCall.args).to.deep.equal([{ action: 'on', device: 'Lampe Salon' }]);
    expect(result).to.deep.equal(toolResult);
  });

  it('should return a tool error with the error message when a tool callback throws', async () => {
    tools[0].cb = stub().rejects(new Error('the MQTT integration is not configured or not running'));

    const server = mcpHandler.createServer();
    const registeredCb = server.registerTool.firstCall.args[2];
    const result = await registeredCb({ action: 'on', device: 'Lampe Salon' });

    expect(result).to.deep.equal({
      content: [{ type: 'text', text: 'the MQTT integration is not configured or not running' }],
      isError: true,
    });
  });

  it('should return a tool error with a fallback text when the thrown error has no message', async () => {
    // ServiceNotConfiguredError is thrown without a message when an
    // integration is not running: the result text must still be a string.
    tools[0].cb = stub().rejects(new ServiceNotConfiguredError());

    const server = mcpHandler.createServer();
    const registeredCb = server.registerTool.firstCall.args[2];
    const result = await registeredCb({ action: 'on', device: 'Lampe Salon' });

    expect(result).to.deep.equal({
      content: [{ type: 'text', text: 'unknown error' }],
      isError: true,
    });
  });

  it('should return a tool error with a fallback text when the error message is not a string', async () => {
    const error = new Error();
    error.message = { code: 42 };
    tools[0].cb = stub().rejects(error);

    const server = mcpHandler.createServer();
    const registeredCb = server.registerTool.firstCall.args[2];
    const result = await registeredCb({ action: 'on', device: 'Lampe Salon' });

    expect(result).to.deep.equal({
      content: [{ type: 'text', text: 'unknown error' }],
      isError: true,
    });
  });

  it('should not log the raw rejection when it has no string stack', async () => {
    // An integration can reject with a plain object carrying its request
    // config: logging that object would put its headers in the logs.
    const rejection = { config: { headers: { Authorization: 'Bearer synthetic-test-token' } } };
    tools[0].cb = stub().rejects(rejection);
    const loggerStub = stub(logger, 'error');
    try {
      const server = mcpHandler.createServer();
      const registeredCb = server.registerTool.firstCall.args[2];
      const result = await registeredCb({ action: 'on', device: 'Lampe Salon' });

      expect(result).to.deep.equal({
        content: [{ type: 'text', text: 'unknown error' }],
        isError: true,
      });
      expect(loggerStub.callCount).to.eq(1);
      expect(loggerStub.firstCall.args).to.deep.equal(['MCP tool device.turn-on-off failed:', 'no stack available']);
      expect(JSON.stringify(loggerStub.firstCall.args)).to.not.include('synthetic-test-token');
      expect(JSON.stringify(loggerStub.firstCall.args)).to.not.include('Authorization');
    } finally {
      loggerStub.restore();
    }
  });

  it('should create a new server on each call', () => {
    const firstServer = mcpHandler.createServer();
    const secondServer = mcpHandler.createServer();

    expect(mcpHandler.mcp.McpServer.callCount).to.eq(2);
    expect(firstServer).to.not.eq(secondServer);
    expect(secondServer.registerResource.callCount).to.eq(1);
    expect(secondServer.registerTool.callCount).to.eq(1);
  });
});

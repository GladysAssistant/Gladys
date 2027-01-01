const { expect } = require('chai');

const MCPService = require('../../../services/mcp/index');
const { IncomingMessageMock } = require('../../../services/mcp/lib/IncomingMessageMock');
const { ServerResponseMock } = require('../../../services/mcp/lib/ServerResponseMock');

const sendMcpRequest = (
  mcpService,
  body,
  headers = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  },
) =>
  new Promise((resolve) => {
    mcpService.mcpHandler.proxy(new IncomingMessageMock('POST', headers, body), new ServerResponseMock(resolve));
  });

describe('MCP proxy with the real MCP SDK', () => {
  let mcpService;

  beforeEach(async () => {
    const gladys = {
      room: {
        getAll: async () => [],
      },
      scene: {
        get: async () => [],
      },
      user: {
        get: async () => [],
      },
      house: {
        get: async () => [],
      },
      calendar: {
        get: async () => [],
      },
      area: {
        get: async () => [],
      },
      device: {
        get: async () => [],
        getBySelector: async () => null,
        getDeviceFeaturesAggregates: async () => [],
      },
      variable: {
        getValue: async () => 'Europe/Paris',
      },
      event: {
        on: () => {},
        removeListener: () => {},
      },
    };
    mcpService = MCPService(gladys);
    await mcpService.start();
  });

  afterEach(async () => {
    await mcpService.stop();
  });

  it('should answer consecutive requests', async () => {
    const first = await sendMcpRequest(mcpService, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const second = await sendMcpRequest(mcpService, { jsonrpc: '2.0', id: 2, method: 'tools/list' });

    expect(first.status).to.eq(200);
    expect(first.body.id).to.eq(1);
    expect(first.body.result.tools)
      .to.be.an('array')
      .with.length.above(0);
    expect(second.status).to.eq(200);
    expect(second.body.id).to.eq(2);
    expect(second.body.result.tools).to.deep.equal(first.body.result.tools);
  });

  it('should answer overlapping requests, each on its own response', async () => {
    const responses = await Promise.all([
      sendMcpRequest(mcpService, { jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      sendMcpRequest(mcpService, { jsonrpc: '2.0', id: 2, method: 'resources/list' }),
      sendMcpRequest(mcpService, { jsonrpc: '2.0', id: 3, method: 'tools/list' }),
    ]);

    expect(responses.map(({ status }) => status)).to.deep.equal([200, 200, 200]);
    expect(responses.map(({ body }) => body.id)).to.deep.equal([1, 2, 3]);
    expect(responses[0].body.result.tools)
      .to.be.an('array')
      .with.length.above(0);
    expect(responses[1].body.result.resources).to.be.an('array');
    expect(responses[2].body.result.tools).to.deep.equal(responses[0].body.result.tools);
  });

  it('should answer a client initializing the connection', async () => {
    const { status, body } = await sendMcpRequest(mcpService, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'test-client', version: '1.0.0' },
      },
    });

    expect(status).to.eq(200);
    expect(body.result.protocolVersion).to.eq('2025-06-18');
    expect(body.result.serverInfo).to.deep.equal({ name: 'Gladys', title: 'Gladys', version: '1.0.0' });
    expect(body.result.capabilities).to.have.all.keys('resources', 'tools');
  });

  it('should answer a request whose header names are not lower-cased', async () => {
    const { status, body } = await sendMcpRequest(
      mcpService,
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    );

    expect(status).to.eq(200);
    expect(body.result.tools)
      .to.be.an('array')
      .with.length.above(0);
  });

  it('should call a tool with its validated arguments', async () => {
    const { status, body } = await sendMcpRequest(mcpService, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'time_compare_times',
        arguments: { operator: 'before', reference_time: '09:00', compare_to: '10:00' },
      },
    });

    expect(status).to.eq(200);
    expect(body.result).to.not.have.property('isError');
    expect(body.result.content).to.have.lengthOf(1);
    expect(body.result.content[0].type).to.eq('text');
    // Encoded by the real TOON library
    expect(body.result.content[0].text).to.include('result: true\ndifference_minutes: -60');
  });

  it('should reject invalid tool arguments', async () => {
    const { status, body } = await sendMcpRequest(mcpService, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'time_compare_times', arguments: { operator: 'unknown' } },
    });

    expect(status).to.eq(200);
    expect(body.result.isError).to.eq(true);
    expect(body.result.content[0].text).to.include('Invalid arguments for tool time_compare_times');
  });

  it('should answer an error when the tool does not exist', async () => {
    const { status, body } = await sendMcpRequest(mcpService, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'unknown_tool', arguments: {} },
    });

    expect(status).to.eq(200);
    expect(body.id).to.eq(1);
    expect(body.error.code).to.eq(-32602);
  });

  it('should read the home resource', async () => {
    const { status, body } = await sendMcpRequest(mcpService, {
      jsonrpc: '2.0',
      id: 1,
      method: 'resources/read',
      params: { uri: 'schema://home' },
    });

    expect(status).to.eq(200);
    expect(body.result.contents).to.have.lengthOf(1);
    expect(body.result.contents[0].uri).to.eq('schema://home');
    expect(JSON.parse(body.result.contents[0].text)).to.be.an('object');
  });
});

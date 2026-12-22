const sinon = require('sinon').createSandbox();

const { assert } = sinon;

const TasmotaHTTPHandler = require('../../../../../services/tasmota/lib/http');

describe('Tasmota - HTTP - scan with credentials', () => {
  let tasmotaHandler;
  let statusStub;

  beforeEach(() => {
    tasmotaHandler = new TasmotaHTTPHandler({ gladys: {}, serviceId: 'service-uuid-random' });
    // Stub the status step: the scan only has to hand every address over with the
    // credentials of the options, the status/buildUrl handling is tested elsewhere.
    statusStub = sinon.stub().returns(null);
    tasmotaHandler.status = statusStub;
  });

  afterEach(() => {
    sinon.restore();
  });

  it('scan single IP with credentials', () => {
    const options = {
      singleAddress: '192.168.1.1',
      username: 'admin',
      password: 'secret',
    };
    tasmotaHandler.scan(options);

    assert.calledWith(statusStub, '192.168.1.1', 'admin', 'secret');
  });

  it('scan IP range with credentials', () => {
    const options = {
      firstAddress: '192.168.1.1',
      lastAddress: '192.168.1.3',
      username: 'admin',
      password: 'secret',
    };
    tasmotaHandler.scan(options);

    // Every address of the range is probed with the credentials given in the options,
    // like the single-address scan: devices protected by a username/password answer
    // with an authentication error otherwise.
    assert.calledWith(statusStub, '192.168.1.1', 'admin', 'secret');
    assert.calledWith(statusStub, '192.168.1.2', 'admin', 'secret');
    assert.calledWith(statusStub, '192.168.1.3', 'admin', 'secret');
  });
});

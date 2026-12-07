const sinon = require('sinon').createSandbox();
const { expect, assert: chaiAssert } = require('chai');

const { fake, assert } = sinon;

const MatterHandler = require('../../../../services/matter/lib');
const { NotFoundError, ServiceNotConfiguredError } = require('../../../../utils/coreErrors');

describe('Matter.getCommissionedNode', () => {
  let matterHandler;
  let node;

  beforeEach(() => {
    matterHandler = new MatterHandler({ job: { wrapper: fake.returns(null) } }, {}, {}, 'service-1');
    node = { isConnected: true };
    matterHandler.commissioningController = {
      getCommissionedNodesDetails: fake.returns([{ nodeId: 12n }, { nodeId: 1234n, deviceData: {} }]),
      getNode: fake.resolves(node),
    };
  });

  afterEach(() => {
    sinon.reset();
  });

  it('should give a commissioned node and its detail, from the controller', async () => {
    const result = await matterHandler.getCommissionedNode(1234n);
    assert.calledOnceWithExactly(matterHandler.commissioningController.getNode, 1234n);
    expect(result.node).to.equal(node);
    expect(result.nodeDetail).to.deep.equal({ nodeId: 1234n, deviceData: {} });
  });

  it('should refuse a node which is not commissioned', async () => {
    await chaiAssert.isRejected(matterHandler.getCommissionedNode(5n), NotFoundError);
    assert.notCalled(matterHandler.commissioningController.getNode);
  });

  it('should refuse when Matter is not started', async () => {
    matterHandler.commissioningController = null;
    await chaiAssert.isRejected(matterHandler.getCommissionedNode(1234n), ServiceNotConfiguredError);
  });
});

const sinon = require('sinon').createSandbox();
const { expect, assert: chaiAssert } = require('chai');

const { fake, assert } = sinon;

// eslint-disable-next-line import/no-unresolved
const { Identify } = require('@matter/main/clusters');

const MatterHandler = require('../../../../services/matter/lib');
const { BadParameters, NotFoundError } = require('../../../../utils/coreErrors');

describe('Matter.identifyNode', () => {
  let matterHandler;
  let identifyClusterClient;
  let node;

  beforeEach(() => {
    matterHandler = new MatterHandler({ job: { wrapper: fake.returns(null) } }, {}, {}, 'service-1');
    identifyClusterClient = { identify: fake.resolves(null) };
    const outlet = (number) => ({
      number,
      getClusterClientById: (id) => (id === Identify.Complete.id ? identifyClusterClient : undefined),
      getChildEndpoints: () => [],
    });
    node = {
      isConnected: true,
      getDevices: () => [
        outlet(1),
        outlet(2),
        { number: 3, getClusterClientById: () => undefined, getChildEndpoints: () => [] },
      ],
    };
    matterHandler.commissioningController = {
      getCommissionedNodesDetails: fake.returns([{ nodeId: 1234n }]),
      getNode: fake.resolves(node),
    };
  });

  afterEach(() => {
    sinon.reset();
  });

  it('should make every endpoint of the node identify itself', async () => {
    const result = await matterHandler.identifyNode(1234n);
    expect(result).to.deep.equal({ identified_endpoints: 2 });
    assert.calledTwice(identifyClusterClient.identify);
    assert.alwaysCalledWithExactly(identifyClusterClient.identify, { identifyTime: 15 });
  });

  it('should use the given duration', async () => {
    await matterHandler.identifyNode(1234n, { seconds: 5 });
    assert.alwaysCalledWithExactly(identifyClusterClient.identify, { identifyTime: 5 });
  });

  it('should refuse an unknown node', async () => {
    await chaiAssert.isRejected(matterHandler.identifyNode(5n), NotFoundError);
  });

  it('should find the node through the controller, not through the nodes already handled', async () => {
    // a node of the former controller (nightly backup), or none while the node waits for its turn
    matterHandler.nodesMap.set(1234n, { getDevices: () => [] });
    const result = await matterHandler.identifyNode(1234n);
    assert.calledOnceWithExactly(matterHandler.commissioningController.getNode, 1234n);
    expect(result).to.deep.equal({ identified_endpoints: 2 });
  });

  it('should refuse a node which can not identify itself', async () => {
    node.getDevices = () => [{ number: 1, getClusterClientById: () => undefined, getChildEndpoints: () => [] }];
    await chaiAssert.isRejected(matterHandler.identifyNode(1234n), BadParameters);
  });

  describe('on a bridge', () => {
    let lamps;

    beforeEach(() => {
      const lamp = (number) => ({
        number,
        clusterClient: { identify: fake.resolves(null) },
        getClusterClientById(id) {
          return id === Identify.Complete.id ? this.clusterClient : undefined;
        },
        // matter.js gives no child endpoint list for a leaf
        getChildEndpoints: () => undefined,
      });
      lamps = [lamp(3), lamp(4), lamp(5)];
      node.getDevices = () => [{ number: 1, getClusterClientById: () => undefined, getChildEndpoints: () => lamps }];
    });

    it('should skip the bridged devices the bridge can not reach', async () => {
      matterHandler.unreachableDevicePaths.set('1234', new Set(['1:child_endpoint:4']));
      const result = await matterHandler.identifyNode(1234n);
      expect(result).to.deep.equal({ identified_endpoints: 2 });
      assert.calledOnce(lamps[0].clusterClient.identify);
      assert.notCalled(lamps[1].clusterClient.identify);
      assert.calledOnce(lamps[2].clusterClient.identify);
    });

    it('should skip a bridged device the bridge reports unreachable while the node connects', async () => {
      node.isConnected = false;
      node.events = { stateChanged: { on: fake(), off: fake() } };
      node.connect = () => {
        matterHandler.unreachableDevicePaths.set('1234', new Set(['1:child_endpoint:4']));
        node.isConnected = true;
      };
      const result = await matterHandler.identifyNode(1234n);
      expect(result).to.deep.equal({ identified_endpoints: 2 });
      assert.notCalled(lamps[1].clusterClient.identify);
    });

    it('should reconnect a bridge whose devices were all marked unreachable before it went offline', async () => {
      matterHandler.unreachableDevicePaths.set(
        '1234',
        new Set(['1:child_endpoint:3', '1:child_endpoint:4', '1:child_endpoint:5']),
      );
      node.isConnected = false;
      node.events = { stateChanged: { on: fake(), off: fake() } };
      node.connect = () => {
        // once reconnected, the bridge reports the lamps reachable again
        matterHandler.unreachableDevicePaths.set('1234', new Set());
        node.isConnected = true;
      };
      const result = await matterHandler.identifyNode(1234n);
      expect(result).to.deep.equal({ identified_endpoints: 3 });
    });

    it('should count only the endpoints which answered', async () => {
      lamps[1].clusterClient.identify = fake.rejects(new Error('timeout'));
      const result = await matterHandler.identifyNode(1234n);
      expect(result).to.deep.equal({ identified_endpoints: 2 });
      // every command was sent, the failure did not stop the others
      lamps.forEach((lamp) => assert.calledOnce(lamp.clusterClient.identify));
    });

    it('should fail when no endpoint answered', async () => {
      lamps.forEach((lamp) => {
        lamp.clusterClient.identify = fake.rejects(new Error('timeout'));
      });
      await chaiAssert.isRejected(matterHandler.identifyNode(1234n), 'Matter: Node 1234 could not identify itself');
    });

    it('should fail when the bridge can reach none of them', async () => {
      matterHandler.unreachableDevicePaths.set(
        '1234',
        new Set(['1:child_endpoint:3', '1:child_endpoint:4', '1:child_endpoint:5']),
      );
      await chaiAssert.isRejected(
        matterHandler.identifyNode(1234n),
        'Matter: Node 1234 can not reach any of its devices which identify themselves',
      );
      lamps.forEach((lamp) => assert.notCalled(lamp.clusterClient.identify));
    });
  });

  it('should tell when the node is unreachable', async () => {
    node.isConnected = false;
    node.connect = fake.throws(new Error('offline'));
    node.events = { stateChanged: { on: fake(), off: fake() } };
    await chaiAssert.isRejected(matterHandler.identifyNode(1234n), 'Matter: Node 1234 is unreachable');
    assert.notCalled(identifyClusterClient.identify);
  });
});

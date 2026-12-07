const sinon = require('sinon').createSandbox();
const { expect } = require('chai');

const { fake, assert } = sinon;

const MatterHandler = require('../../../../services/matter/lib');
const { getConnectionState } = require('../../../../services/matter/lib/matter.nodeStatus');
const { EVENTS } = require('../../../../utils/constants');
const { MATTER_WEBSOCKET_MESSAGE_TYPES } = require('../../../../services/matter/utils/constants');

describe('Matter.nodeStatus', () => {
  let matterHandler;
  let gladys;
  let clock;

  beforeEach(() => {
    clock = sinon.useFakeTimers(new Date('2026-11-24T10:00:00.000Z'));
    gladys = {
      job: {
        wrapper: fake.returns(null),
      },
      event: {
        emit: fake(),
      },
      variable: {
        setValue: fake.resolves(null),
        getValue: fake.resolves(null),
      },
    };
    matterHandler = new MatterHandler(gladys, {}, {}, 'service-1');
    matterHandler.commissioningController = {
      getCommissionedNodesDetails: fake.returns([{ nodeId: 1234n }, { nodeId: 1236n }]),
    };
  });

  afterEach(() => {
    matterHandler.stopSavingLastContacts();
    clock.restore();
    sinon.reset();
  });

  const lastPayload = () => gladys.event.emit.lastCall.args[1].payload;

  it('should record a connected node and tell the fronts', () => {
    matterHandler.setNodeStatus(1234n, 0);
    assert.calledOnceWithExactly(gladys.event.emit, EVENTS.WEBSOCKET.SEND_ALL, {
      type: MATTER_WEBSOCKET_MESSAGE_TYPES.NODE_STATUS_CHANGED,
      payload: {
        node_id: '1234',
        status: 'connected',
        available: true,
        last_contact: new Date('2026-11-24T10:00:00.000Z'),
        unreachable_device_paths: [],
      },
    });
  });

  it('should ignore a state which does not change the status', () => {
    matterHandler.setNodeStatus(1234n, 0);
    matterHandler.setNodeStatus(1234n, 0);
    assert.calledOnce(gladys.event.emit);
  });

  it('should keep a reconnecting node available during the grace delay, then make it unavailable', async () => {
    matterHandler.setNodeStatus(1234n, 0);
    await clock.tickAsync(1000);
    matterHandler.setNodeStatus(1234n, 2);
    expect(lastPayload()).to.deep.include({ status: 'reconnecting', available: true });
    // the last contact is kept while reconnecting
    expect(lastPayload().last_contact).to.deep.equal(new Date('2026-11-24T10:00:00.000Z'));
    await clock.tickAsync(30000);
    assert.calledThrice(gladys.event.emit);
    expect(lastPayload()).to.deep.include({ status: 'reconnecting', available: false });
    expect(matterHandler.nodeStatusTimers.size).to.equal(0);
    // the node was lost: its last contact is saved once
    sinon.assert.calledOnceWithExactly(
      gladys.variable.setValue,
      'MATTER_LAST_CONTACTS',
      JSON.stringify({ 1234: '2026-11-24T10:00:00.000Z' }),
      'service-1',
    );
  });

  it('should not make a node unavailable when it came back during the grace delay', async () => {
    matterHandler.setNodeStatus(1234n, 0);
    matterHandler.setNodeStatus(1234n, 2);
    await clock.tickAsync(10000);
    matterHandler.setNodeStatus(1234n, 0);
    await clock.tickAsync(30000);
    assert.calledThrice(gladys.event.emit);
    expect(lastPayload()).to.deep.include({ status: 'connected', available: true });
  });

  it('should not make a node unavailable when its reconnection was replaced by another one', async () => {
    matterHandler.setNodeStatus(1234n, 0);
    matterHandler.setNodeStatus(1234n, 2);
    const timer = matterHandler.nodeStatusTimers.get('1234');
    // a reconnection started again: the former timer is not the current one anymore
    matterHandler.nodeStatuses.set('1234', { status: 'reconnecting', since: new Date(), available: true });
    matterHandler.nodeStatusTimers.delete('1234');
    clock.runToLast();
    expect(timer).to.not.equal(undefined);
    assert.calledTwice(gladys.event.emit);
  });

  it('should keep the grace delay running when matter.js waits for the address of the node', async () => {
    matterHandler.setNodeStatus(1234n, 0);
    matterHandler.setNodeStatus(1234n, 2);
    await clock.tickAsync(2000);
    // the mDNS record expired during a reboot: Reconnecting -> WaitingForDeviceDiscovery
    matterHandler.setNodeStatus(1234n, 3);
    expect(lastPayload()).to.deep.include({ status: 'waiting-for-discovery', available: true });
    // the delay is not started again: it ends 30 s after the node was lost
    await clock.tickAsync(27999);
    expect(lastPayload()).to.deep.include({ status: 'waiting-for-discovery', available: true });
    await clock.tickAsync(1);
    expect(lastPayload()).to.deep.include({ status: 'waiting-for-discovery', available: false });
    expect(matterHandler.nodeStatusTimers.size).to.equal(0);
  });

  it('should give no grace delay to a node waiting for its address once the delay ended', async () => {
    matterHandler.setNodeStatus(1234n, 0);
    matterHandler.setNodeStatus(1234n, 2);
    await clock.tickAsync(30000);
    matterHandler.setNodeStatus(1234n, 3);
    expect(lastPayload()).to.deep.include({ status: 'waiting-for-discovery', available: false });
    // nor to a node which disconnects during the delay
    matterHandler.setNodeStatus(1235n, 0);
    matterHandler.setNodeStatus(1235n, 2);
    matterHandler.setNodeStatus(1235n, 1);
    expect(lastPayload()).to.deep.include({ node_id: '1235', status: 'disconnected', available: false });
  });

  it('should give no grace delay to a node which was not connected', async () => {
    // matter.js creates every node reconnecting: an unplugged node is not announced as available
    matterHandler.setNodeStatus(1234n, 2);
    expect(lastPayload()).to.deep.include({ status: 'reconnecting', available: false });
    expect(matterHandler.nodeStatusTimers.size).to.equal(0);
    // nor a node coming back from an outage
    matterHandler.setNodeStatus(1235n, 1);
    matterHandler.setNodeStatus(1235n, 2);
    expect(lastPayload()).to.deep.include({ node_id: '1235', status: 'reconnecting', available: false });
    expect(matterHandler.nodeStatusTimers.size).to.equal(0);
    await clock.tickAsync(30000);
    assert.calledThrice(gladys.event.emit);
  });

  it('should make an offline node unavailable at once, and an unknown state counts as offline', () => {
    matterHandler.setNodeStatus(1234n, 3);
    expect(lastPayload()).to.deep.include({
      status: 'waiting-for-discovery',
      available: false,
      last_contact: null,
    });
    matterHandler.setNodeStatus(1235n, 42);
    expect(lastPayload()).to.deep.include({ node_id: '1235', status: 'disconnected', available: false });
  });

  it('should record the last contact of a node', async () => {
    // a node not watched is not touched
    matterHandler.touchNode(1234n);
    expect(matterHandler.lastContacts.size).to.equal(0);
    matterHandler.setNodeStatus(1234n, 0);
    await clock.tickAsync(5000);
    matterHandler.touchNode(1234n);
    expect(matterHandler.getNodeStatus(1234n).last_contact).to.deep.equal(new Date('2026-11-24T10:00:05.000Z'));
  });

  it('should follow the reachability of the bridged devices', () => {
    matterHandler.setDeviceReachability(1234n, '1:child_endpoint:3', true);
    matterHandler.setDeviceReachability(1234n, '1:child_endpoint:3', undefined);
    assert.notCalled(gladys.event.emit);
    matterHandler.setDeviceReachability(1234n, '1:child_endpoint:3', false);
    expect(lastPayload()).to.deep.include({ node_id: '1234', unreachable_device_paths: ['1:child_endpoint:3'] });
    matterHandler.setDeviceReachability(1234n, '1:child_endpoint:3', false);
    assert.calledOnce(gladys.event.emit);
    matterHandler.setDeviceReachability(1234n, '1:child_endpoint:3', true);
    expect(lastPayload().unreachable_device_paths).to.deep.equal([]);
    assert.calledTwice(gladys.event.emit);
  });

  it('should give the status of a node not followed yet from matter.js', () => {
    expect(matterHandler.getNodeStatus(1234n, { connectionState: 0 })).to.deep.equal({
      status: 'connected',
      available: true,
      since: null,
      last_contact: null,
      unreachable_device_paths: [],
    });
    expect(matterHandler.getNodeStatus(1234n, { isConnected: false, connectionState: 9 })).to.deep.include({
      status: 'disconnected',
      available: false,
      last_contact: null,
    });
    expect(matterHandler.getNodeStatus(1234n)).to.deep.include({ status: 'disconnected', last_contact: null });
    // a last contact saved before Gladys restarted
    matterHandler.lastContacts.set('1234', new Date('2026-11-20T08:00:00.000Z'));
    expect(matterHandler.getNodeStatus(1234n, { connectionState: 2 })).to.deep.include({
      status: 'reconnecting',
      available: false,
      last_contact: new Date('2026-11-20T08:00:00.000Z'),
    });
  });

  it('should save the last contacts, and only log a failure', async () => {
    matterHandler.lastContacts.set('1234', new Date('2026-11-24T10:00:00.000Z'));
    matterHandler.lastContactsChanged = true;
    await matterHandler.saveLastContacts();
    sinon.assert.calledOnceWithExactly(
      gladys.variable.setValue,
      'MATTER_LAST_CONTACTS',
      JSON.stringify({ 1234: '2026-11-24T10:00:00.000Z' }),
      'service-1',
    );
    expect(matterHandler.lastContactsChanged).to.equal(false);
    gladys.variable.setValue = fake.rejects(new Error('database locked'));
    await matterHandler.saveLastContacts();
    // saved again later
    expect(matterHandler.lastContactsChanged).to.equal(true);
  });

  it('should save the last contacts one after the other', async () => {
    let endFirstSave;
    gladys.variable.setValue = sinon.stub();
    gladys.variable.setValue.onFirstCall().returns(
      new Promise((resolve) => {
        endFirstSave = resolve;
      }),
    );
    gladys.variable.setValue.onSecondCall().resolves(null);
    matterHandler.lastContacts.set('1234', new Date('2026-11-24T10:00:00.000Z'));
    const firstSave = matterHandler.saveLastContacts();
    matterHandler.lastContacts.set('1235', new Date('2026-11-24T10:00:01.000Z'));
    const secondSave = matterHandler.saveLastContacts();
    await clock.tickAsync(0);
    // the second write waits for the first one: two writes at once could create the variable twice
    assert.calledOnce(gladys.variable.setValue);
    endFirstSave(null);
    await Promise.all([firstSave, secondSave]);
    assert.calledTwice(gladys.variable.setValue);
    expect(gladys.variable.setValue.secondCall.args[1]).to.equal(
      JSON.stringify({ 1234: '2026-11-24T10:00:00.000Z', 1235: '2026-11-24T10:00:01.000Z' }),
    );
  });

  it('should save the last contacts every few minutes, only when one moved', async () => {
    matterHandler.startSavingLastContacts();
    // nothing moved
    await clock.tickAsync(5 * 60 * 1000);
    assert.notCalled(gladys.variable.setValue);
    matterHandler.setNodeStatus(1234n, 0);
    await clock.tickAsync(60 * 1000);
    matterHandler.touchNode(1234n);
    await clock.tickAsync(4 * 60 * 1000);
    sinon.assert.calledOnceWithExactly(
      gladys.variable.setValue,
      'MATTER_LAST_CONTACTS',
      JSON.stringify({ 1234: '2026-11-24T10:06:00.000Z' }),
      'service-1',
    );
    // nothing moved since
    await clock.tickAsync(5 * 60 * 1000);
    assert.calledOnce(gladys.variable.setValue);
    // started again (the controller restarts each night): one interval only
    matterHandler.startSavingLastContacts();
    matterHandler.startSavingLastContacts();
    matterHandler.touchNode(1234n);
    await clock.tickAsync(5 * 60 * 1000);
    assert.calledTwice(gladys.variable.setValue);
    matterHandler.stopSavingLastContacts();
    matterHandler.touchNode(1234n);
    await clock.tickAsync(10 * 60 * 1000);
    assert.calledTwice(gladys.variable.setValue);
  });

  it('should read the last contacts saved before Gladys restarted', async () => {
    matterHandler.commissioningController.getCommissionedNodesDetails = fake.returns([
      { nodeId: 1234n },
      { nodeId: 1235n },
      { nodeId: 1236n },
    ]);
    gladys.variable.getValue = fake.resolves(
      JSON.stringify({
        1234: '2026-11-20T08:00:00.000Z',
        1235: 'not a date',
        1236: '2026-11-21T08:00:00.000Z',
        // a node removed meanwhile
        1237: '2026-11-21T08:00:00.000Z',
      }),
    );
    // a contact already known since the controller started wins
    matterHandler.lastContacts.set('1236', new Date('2026-11-24T10:00:00.000Z'));
    await matterHandler.loadLastContacts();
    sinon.assert.calledOnceWithExactly(gladys.variable.getValue, 'MATTER_LAST_CONTACTS', 'service-1');
    expect(Array.from(matterHandler.lastContacts.entries())).to.deep.equal([
      ['1236', new Date('2026-11-24T10:00:00.000Z')],
      ['1234', new Date('2026-11-20T08:00:00.000Z')],
    ]);
  });

  it('should start without saved last contacts, or with an unreadable value', async () => {
    await matterHandler.loadLastContacts();
    expect(matterHandler.lastContacts.size).to.equal(0);
    gladys.variable.getValue = fake.resolves('{not json');
    await matterHandler.loadLastContacts();
    expect(matterHandler.lastContacts.size).to.equal(0);
  });

  it('should read the connection state of matter.js', () => {
    expect(getConnectionState({ connectionState: 2 })).to.equal(2);
    expect(getConnectionState({ isConnected: true })).to.equal(0);
    expect(getConnectionState({ isConnected: false })).to.equal(1);
  });

  it('should forget the status of one node, or of all nodes', async () => {
    matterHandler.setNodeStatus(1234n, 0);
    matterHandler.setNodeStatus(1235n, 0);
    matterHandler.setNodeStatus(1234n, 2);
    matterHandler.setNodeStatus(1235n, 2);
    matterHandler.setDeviceReachability(1234n, '1:child_endpoint:3', false);
    matterHandler.bridgedDevices.set('1234', new Map());
    matterHandler.lastContacts.set('1234', new Date());
    matterHandler.lastContacts.set('1235', new Date());
    matterHandler.clearNodeStatuses(1234n);
    expect(Array.from(matterHandler.lastContacts.keys())).to.deep.equal(['1235']);
    expect(Array.from(matterHandler.nodeStatuses.keys())).to.deep.equal(['1235']);
    expect(Array.from(matterHandler.nodeStatusTimers.keys())).to.deep.equal(['1235']);
    expect(matterHandler.unreachableDevicePaths.size).to.equal(0);
    expect(matterHandler.bridgedDevices.size).to.equal(0);
    matterHandler.clearNodeStatuses();
    expect(matterHandler.nodeStatuses.size).to.equal(0);
    // kept for when the controller starts again
    expect(matterHandler.lastContacts.size).to.equal(1);
    expect(matterHandler.nodeStatusTimers.size).to.equal(0);
    // no timer left to make a forgotten node unavailable
    const emitted = gladys.event.emit.callCount;
    await clock.tickAsync(60000);
    expect(gladys.event.emit.callCount).to.equal(emitted);
  });
});

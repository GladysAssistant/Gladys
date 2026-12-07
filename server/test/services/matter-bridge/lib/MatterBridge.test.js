const { expect } = require('chai');
const sinon = require('sinon').createSandbox();
const proxyquire = require('proxyquire').noCallThru();

const { EVENTS, COVER_STATE } = require('../../../../utils/constants');
const { BadParameters, ConflictError } = require('../../../../utils/coreErrors');
const { VARIABLES, ERROR_CODES } = require('../../../../services/matter-bridge/lib/constants');
const { createMatter, feature } = require('../fakes');

const fse = { ensureDir: sinon.stub().resolves(), remove: sinon.stub().resolves() };
const checkIpv6 = sinon.stub().returns({ hasIpv6: true, ipv6Interfaces: [] });
const backup = {
  isStorageEmpty: sinon.stub().resolves(false),
  createBackup: sinon.stub().resolves('YmFja3Vw'),
  restoreBackup: sinon.stub().resolves(),
};
const MatterBridge = proxyquire('../../../../services/matter-bridge/lib/MatterBridge', {
  'fs-extra': fse,
  '../../../utils/checkIpv6': { checkIpv6 },
  './backup': backup,
});

const SERVICE_ID = 'a810b8db-6d04-4697-bed3-c4b72c996279';

describe('MatterBridge', () => {
  let gladys;
  let variables;
  let devices;
  let matter;
  let bridge;
  let matterbridgeEnabled;

  const light = {
    id: 'light-id',
    name: 'Light',
    selector: 'light',
    features: [feature('light-binary', 'light', 'binary')],
  };
  const sensor = {
    id: 'sensor-id',
    name: 'Sensor',
    selector: 'sensor',
    features: [feature('sensor-t', 'temperature-sensor', 'decimal'), feature('sensor-h', 'humidity-sensor', 'decimal')],
  };
  const unsupported = { id: 'u-id', name: 'U', selector: 'u', features: [feature('u-f', 'unknown', 'decimal')] };

  beforeEach(() => {
    variables = { [VARIABLES.ENABLED]: 'true' };
    devices = [light, sensor, unsupported];
    matterbridgeEnabled = false;
    gladys = {
      config: { storage: '/var/lib/gladysassistant/gladys.db' },
      system: { gladysVersion: 'v4.70.1' },
      variable: {
        getValue: sinon.stub().callsFake(async (name) => (name in variables ? variables[name] : null)),
        setValue: sinon.stub().callsFake(async (name, value) => {
          variables[name] = value;
        }),
        destroy: sinon.stub().callsFake(async (name) => {
          delete variables[name];
        }),
      },
      device: { get: sinon.stub().callsFake(async () => devices), setValue: sinon.stub().resolves() },
      stateManager: { get: sinon.stub().returns({ last_value: 1 }) },
      event: { on: sinon.stub(), removeListener: sinon.stub(), emit: sinon.stub() },
      service: {
        getService: sinon
          .stub()
          .callsFake((name) =>
            name === 'matterbridge' ? { device: { isEnabled: async () => matterbridgeEnabled } } : null,
          ),
      },
    };
    matter = createMatter();
    bridge = new MatterBridge(gladys, SERVICE_ID, () => matter);
  });

  afterEach(() => {
    sinon.resetHistory();
    fse.remove.resetBehavior();
    fse.remove.resolves();
    backup.isStorageEmpty.resetBehavior();
    backup.isStorageEmpty.resolves(false);
    backup.createBackup.resetBehavior();
    backup.createBackup.resolves('YmFja3Vw');
    backup.restoreBackup.resetBehavior();
    backup.restoreBackup.resolves();
    delete process.env.MATTER_BRIDGE_PORT;
  });

  describe('start', () => {
    it('should not start when disabled, nor load matter.js', async () => {
      const loadMatter = sinon.stub().returns(matter);
      bridge = new MatterBridge(gladys, SERVICE_ID, loadMatter);
      variables[VARIABLES.ENABLED] = 'false';
      await bridge.start();
      expect(bridge.server).to.equal(null);
      sinon.assert.notCalled(fse.ensureDir);
      sinon.assert.notCalled(loadMatter);
    });

    it('should load matter.js once, at the first start', async () => {
      const loadMatter = sinon.stub().returns(matter);
      bridge = new MatterBridge(gladys, SERVICE_ID, loadMatter);
      await bridge.start();
      await bridge.stop();
      await bridge.start();
      sinon.assert.calledOnce(loadMatter);
      expect(bridge.matter).to.equal(matter);
    });

    it('should start the node with the exposed devices', async () => {
      await bridge.start();
      expect(matter.server.started).to.equal(true);
      expect(matter.vars.get('storage.path')).to.equal('/var/lib/gladysassistant/matter-bridge');
      const { options } = matter.server;
      expect(options.network).to.deep.equal({ port: 5540 });
      expect(options.commissioning.passcode).to.be.a('number');
      expect(options.basicInformation).to.include({ softwareVersion: 47001, softwareVersionString: '4.70.1' });
      expect(options.basicInformation.uniqueId).to.not.equal(options.basicInformation.serialNumber);
      const [aggregator] = matter.server.added;
      expect(aggregator.id).to.equal('aggregator');
      expect(aggregator.children.map((c) => c.id)).to.deep.equal(['light', 'sensor']);
      expect(aggregator.children[0].children.map((c) => c.id)).to.deep.equal(['light-light-1']);
      expect(aggregator.children[1].children.map((c) => c.id)).to.deep.equal([
        'sensor-temperature-1',
        'sensor-humidity-1',
      ]);
      expect(bridge.devices.size).to.equal(2);
      sinon.assert.calledWith(gladys.event.on, EVENTS.TRIGGERS.CHECK, bridge.onTriggerCheck);
      sinon.assert.calledWith(gladys.event.on, EVENTS.DEVICE.CREATE, bridge.onDeviceChange);
      sinon.assert.calledWith(gladys.event.on, EVENTS.DEVICE.UPDATE, bridge.onDeviceChange);
      sinon.assert.calledWith(gladys.event.on, EVENTS.DEVICE.DELETE, bridge.onDeviceDelete);
    });

    it('should not start twice', async () => {
      await bridge.start();
      const create = sinon.spy(matter.main.ServerNode, 'create');
      await bridge.start();
      sinon.assert.notCalled(create);
    });

    it('should report a node that cannot start', async () => {
      matter.server.start = async () => {
        throw new Error('Cannot bind to {::}:5540 (code EAFNOSUPPORT)');
      };
      await bridge.start();
      expect(bridge.server).to.equal(null);
      expect(matter.server.closed).to.equal(true);
      const status = await bridge.getStatus();
      expect(status.error).to.equal('Cannot bind to {::}:5540 (code EAFNOSUPPORT)');
      expect(status.errorCode).to.equal(null);
    });

    it('should not start when the Matter port is already in use', async () => {
      matter.server.start = async () => {
        throw new matter.main.AddressInUseError('Cannot bind [::]:5540 because port is already in use');
      };
      await bridge.start();
      expect(bridge.server).to.equal(null);
      expect(matter.server.closed).to.equal(true);
      sinon.assert.calledWith(gladys.event.removeListener, EVENTS.DEVICE.CREATE, bridge.onDeviceChange);
      const status = await bridge.getStatus();
      expect(status).to.include({
        enabled: true,
        running: false,
        error: 'Port 5540 is already in use by another program',
        errorCode: ERROR_CODES.PORT_IN_USE,
      });
    });

    it('should find a port in use behind the error matter.js reports', async () => {
      matter.server.start = async () => {
        const error = new Error('Behaviors have errors');
        error.cause = Object.assign(new Error('bind EADDRINUSE'), { code: 'EADDRINUSE' });
        throw error;
      };
      await bridge.start();
      expect((await bridge.getStatus()).errorCode).to.equal(ERROR_CODES.PORT_IN_USE);
    });

    it('should forget the error of a previous start once started', async () => {
      const realStart = matter.server.start;
      matter.server.start = async () => {
        throw new matter.main.AddressInUseError('port is already in use');
      };
      await bridge.start();
      matter.server.start = realStart;
      await bridge.start();
      const status = await bridge.getStatus();
      expect(status.running).to.equal(true);
      expect(status.error).to.equal(null);
      expect(status.errorCode).to.equal(null);
    });

    it('should not start while the Matterbridge integration is enabled', async () => {
      matterbridgeEnabled = true;
      const create = sinon.spy(matter.main.ServerNode, 'create');
      await bridge.start();
      sinon.assert.notCalled(create);
      expect(bridge.server).to.equal(null);
      const status = await bridge.getStatus();
      expect(status).to.include({
        enabled: true,
        running: false,
        matterbridgeEnabled: true,
        errorCode: ERROR_CODES.MATTERBRIDGE_ENABLED,
      });
    });

    it('should leave out a device that cannot be built', async () => {
      const broken = { ...light, id: 'broken-id', selector: 'broken' };
      devices = [broken, light];
      const realAdd = matter.main.Endpoint.prototype.add;
      sinon.stub(matter.main.Endpoint.prototype, 'add').callsFake(async function add(child) {
        if (child.id === 'broken') {
          throw new Error('conformance');
        }
        return realAdd.call(this, child);
      });
      await bridge.start();
      expect(Array.from(bridge.devices.keys())).to.deep.equal(['light-id']);
      matter.main.Endpoint.prototype.add.restore();
    });

    it('should remove the endpoints of a device whose children cannot be added', async () => {
      devices = [sensor];
      const deleteSpy = sinon.spy(matter.main.Endpoint.prototype, 'delete');
      const realAdd = matter.main.Endpoint.prototype.add;
      sinon.stub(matter.main.Endpoint.prototype, 'add').callsFake(async function add(child) {
        if (child.id === 'sensor-humidity-1') {
          throw new Error('conformance');
        }
        return realAdd.call(this, child);
      });
      await bridge.start();
      expect(bridge.devices.size).to.equal(0);
      sinon.assert.calledOnce(deleteSpy);
      matter.main.Endpoint.prototype.add.restore();
      deleteSpy.restore();
    });

    it('should not fail when a device cannot be built at all', async () => {
      devices = [{ ...light, selector: undefined }];
      await bridge.start();
      expect(bridge.devices.size).to.equal(0);
      expect(bridge.server).to.not.equal(null);
    });
  });

  describe('stop', () => {
    it('should close the node and forget the devices', async () => {
      await bridge.start();
      bridge.windowReopenedAt = Date.now();
      await bridge.stop();
      expect(matter.server.closed).to.equal(true);
      expect(bridge.server).to.equal(null);
      expect(bridge.devices.size).to.equal(0);
      // The next node opens its window at once.
      expect(bridge.windowReopenedAt).to.equal(null);
      sinon.assert.calledWith(gladys.event.removeListener, EVENTS.TRIGGERS.CHECK, bridge.onTriggerCheck);
    });

    it('should erase the devices that left Gladys while it was stopped, on the next start', async () => {
      await bridge.start();
      await bridge.stop();
      devices = [sensor];
      await bridge.start();
      // Closed with the node, the light stayed in the storage: it is erased.
      expect(matter.server.nodeStore.erased).to.deep.equal([{ id: 'light', owner: 'aggregator' }]);
      expect(Array.from(bridge.devices.keys())).to.deep.equal(['sensor-id']);
    });

    it('should stop when not started', async () => {
      await bridge.stop();
      expect(bridge.server).to.equal(null);
    });

    it('should survive a node failing to close', async () => {
      await bridge.start();
      matter.server.close = async () => {
        throw new Error('closing');
      };
      await bridge.stop();
      expect(bridge.server).to.equal(null);
    });
  });

  describe('reset', () => {
    it('should forget every pairing and restart with a new code', async () => {
      await bridge.start();
      const { passcode } = matter.server.options.commissioning;
      await bridge.reset();
      sinon.assert.calledWith(fse.remove, '/var/lib/gladysassistant/matter-bridge');
      sinon.assert.calledWith(gladys.variable.destroy, VARIABLES.PASSCODE, SERVICE_ID);
      sinon.assert.calledWith(gladys.variable.destroy, VARIABLES.DISCRIMINATOR, SERVICE_ID);
      expect(bridge.server).to.not.equal(null);
      expect(bridge.reservedNumbers.size).to.equal(0);
      expect(variables[VARIABLES.PASSCODE]).to.not.equal(undefined);
      expect(typeof passcode).to.equal('number');
      expect(matter.server.options.commissioning.passcode).to.not.equal(passcode);
    });

    it('should report a reset that fails, without restarting the bridge', async () => {
      await bridge.start();
      bridge.setError('port in use', ERROR_CODES.PORT_IN_USE);
      fse.remove.rejects(new Error('read-only'));
      await bridge.reset();
      expect(bridge.server).to.equal(null);
      expect(bridge.online).to.equal(false);
      expect(bridge.lastError).to.equal('Unable to reset: read-only');
      expect(bridge.lastErrorCode).to.equal(null);
      // The backup goes first; the pairing code stays, as the pairings do.
      sinon.assert.calledOnceWithExactly(gladys.variable.destroy, VARIABLES.BACKUP, SERVICE_ID);
    });
  });

  describe('serialization', () => {
    it('should create a single node when the bridge is started twice at once', async () => {
      const create = sinon.spy(matter.main.ServerNode, 'create');
      await Promise.all([bridge.start(), bridge.start()]);
      sinon.assert.calledOnce(create);
      create.restore();
    });

    it('should not apply a change queued before a stop to the closed bridge', async () => {
      await bridge.start();
      const created = { ...light, id: 'new-id', selector: 'new' };
      await Promise.all([bridge.stop(), bridge.onDeviceChange(created)]);
      expect(bridge.devices.size).to.equal(0);
    });
  });

  describe('live sync', () => {
    beforeEach(async () => {
      await bridge.start();
    });

    it('should forward Gladys states', async () => {
      await bridge.onTriggerCheck({ type: EVENTS.DEVICE.NEW_STATE, device_feature: 'light-binary', last_value: 0 });
      const [lightEndpoint] = bridge.devices.get('light-id').built.children;
      expect(lightEndpoint.state.onOff.onOff).to.equal(false);
      await bridge.onTriggerCheck({ type: EVENTS.ALARM.ARM, house: 'house' });
    });

    it('should read unknown states as null', () => {
      gladys.stateManager.get.returns(null);
      expect(bridge.readValue({ selector: 'x' })).to.equal(null);
    });

    it('should send Matter commands of a device to Gladys', async () => {
      const coverDevice = {
        id: 'cover-id',
        name: 'Cover',
        selector: 'cover',
        features: [feature('cover-state', 'shutter', 'state')],
      };
      await bridge.onDeviceChange(coverDevice);
      const Behavior = bridge.devices.get('cover-id').built.children[0].type.behaviors[0];
      // Unknown to the state manager: the device and the feature the bridge holds are used.
      gladys.stateManager.get.returns(null);
      new Behavior().handleStopMovement();
      sinon.assert.calledWith(
        gladys.device.setValue,
        coverDevice,
        sinon.match({ selector: 'cover-state' }),
        COVER_STATE.STOP,
      );
    });

    it('should wait for a cover a Matter app moves to report its position', async () => {
      const shutter = {
        id: 'shutter-id',
        name: 'Shutter',
        selector: 'shutter',
        features: [feature('shutter-position', 'shutter', 'position')],
      };
      await bridge.onDeviceChange(shutter);
      const Behavior = bridge.devices.get('shutter-id').built.children[0].type.behaviors[0];
      new Behavior().handleMovement(0, false, 2, 0);
      expect(bridge.bindings.settles.has('shutter-position')).to.equal(true);
      await bridge.onDeviceDelete(shutter);
      expect(bridge.bindings.settles.size).to.equal(0);
    });

    it('should add a created device', async () => {
      const plug = {
        id: 'plug-id',
        name: 'Plug',
        selector: 'plug',
        features: [feature('plug-on', 'switch', 'binary')],
      };
      await bridge.onDeviceChange(plug);
      expect(bridge.devices.has('plug-id')).to.equal(true);
    });

    it('should rename a device in place', async () => {
      const endpoint = bridge.devices.get('light-id').built.root;
      await bridge.onDeviceChange({ ...light, name: 'Kitchen light' });
      expect(bridge.devices.get('light-id').built.root).to.equal(endpoint);
      expect(endpoint.state.bridgedDeviceBasicInformation.nodeLabel).to.equal('Kitchen light');
    });

    it('should keep an unchanged device as it is', async () => {
      const endpoint = bridge.devices.get('light-id').built.root;
      const set = sinon.spy(endpoint, 'set');
      await bridge.onDeviceChange(light);
      sinon.assert.notCalled(set);
    });

    it('should rebuild a changed device under the same endpoint numbers', async () => {
      const { root: endpoint, children } = bridge.devices.get('light-id').built;
      await bridge.onDeviceChange({
        ...light,
        features: [...light.features, feature('light-b', 'battery', 'integer')],
      });
      const rebuilt = bridge.devices.get('light-id').built;
      expect(rebuilt.root).to.not.equal(endpoint);
      // Deleted, not closed: nothing of the former endpoints is left in the storage.
      expect(endpoint.deleted).to.equal(true);
      expect(endpoint.closed).to.equal(false);
      expect(rebuilt.root.number).to.equal(endpoint.number);
      expect(rebuilt.children[0].id).to.equal(children[0].id);
      expect(rebuilt.children[0].number).to.equal(children[0].number);
      expect(rebuilt.root.state).to.have.property('powerSource');
    });

    it('should keep the endpoint of a function when the device gains another one', async () => {
      const [lightEndpoint] = bridge.devices.get('light-id').built.children;
      await bridge.onDeviceChange({
        ...light,
        features: [...light.features, feature('light-t', 'temperature-sensor', 'decimal')],
      });
      const rebuilt = bridge.devices.get('light-id').built.children;
      expect(rebuilt.map((c) => c.id)).to.deep.equal(['light-light-1', 'light-temperature-1']);
      expect(rebuilt[0].number).to.equal(lightEndpoint.number);
      expect(rebuilt[1].number).to.not.equal(lightEndpoint.number);
    });

    it('should remove a device that has nothing to expose anymore, and keep its endpoint numbers', async () => {
      const { root } = bridge.devices.get('light-id').built;
      await bridge.onDeviceChange({ ...light, features: [] });
      expect(bridge.devices.has('light-id')).to.equal(false);
      expect(root.closed).to.equal(true);
      expect(root.deleted).to.equal(false);
    });

    it('should remove a device taken out of the selection, and keep its endpoint numbers', async () => {
      const { root } = bridge.devices.get('light-id').built;
      variables[VARIABLES.EXPOSURE_MODE] = 'selection';
      variables[VARIABLES.EXPOSED_DEVICES] = '["sensor"]';
      await bridge.onDeviceChange(light);
      expect(bridge.devices.has('light-id')).to.equal(false);
      expect(root.closed).to.equal(true);
      expect(root.deleted).to.equal(false);
    });

    it('should give a device put back in the selection the endpoint numbers it had', async () => {
      const numbers = (id) => {
        const { root, children } = bridge.devices.get(id).built;
        return [root, ...children].map(({ number }) => number);
      };
      const lightNumbers = numbers('light-id');
      const sensorNumbers = numbers('sensor-id');
      expect(sensorNumbers).to.have.lengthOf(3);

      await bridge.saveConfig({ exposureMode: 'selection', exposedDevices: ['light'] });
      expect(Array.from(bridge.devices.keys())).to.deep.equal(['light-id']);
      // A device added while the sensor is away does not take its numbers.
      const plug = {
        id: 'plug-id',
        name: 'Plug',
        selector: 'plug',
        features: [feature('plug-on', 'switch', 'binary')],
      };
      devices = [light, sensor, plug];
      await bridge.saveConfig({ exposureMode: 'selection', exposedDevices: ['light', 'plug'] });
      await bridge.saveConfig({ exposureMode: 'selection', exposedDevices: ['light', 'plug', 'sensor'] });

      expect(numbers('sensor-id')).to.deep.equal(sensorNumbers);
      expect(numbers('light-id')).to.deep.equal(lightNumbers);
      expect(sensorNumbers).to.not.include.members(numbers('plug-id'));
    });

    it('should forget the endpoint numbers of a deleted device', async () => {
      const { root } = bridge.devices.get('light-id').built;
      await bridge.onDeviceDelete(light);
      expect(bridge.devices.has('light-id')).to.equal(false);
      expect(root.deleted).to.equal(true);
      expect(root.closed).to.equal(false);
      await bridge.onDeviceDelete(unsupported);
    });

    it('should forget the endpoint numbers of a device that left Gladys while syncing', async () => {
      const lightRoot = bridge.devices.get('light-id').built.root;
      const sensorRoot = bridge.devices.get('sensor-id').built.root;
      // The light is gone from Gladys, the sensor is only taken out of the selection.
      devices = [sensor];
      await bridge.saveConfig({ exposureMode: 'selection', exposedDevices: [] });
      expect(bridge.devices.size).to.equal(0);
      expect(lightRoot.deleted).to.equal(true);
      expect(sensorRoot.closed).to.equal(true);
      expect(sensorRoot.deleted).to.equal(false);
    });

    it('should give a device whose rebuild failed its endpoint numbers once it is built again', async () => {
      const { root, children } = bridge.devices.get('light-id').built;
      const withBattery = { ...light, features: [...light.features, feature('light-b', 'battery', 'integer')] };
      const realAdd = matter.main.Endpoint.prototype.add;
      const add = sinon.stub(matter.main.Endpoint.prototype, 'add').callsFake(async function failing(child) {
        if (child.id === 'light') {
          throw new Error('conformance');
        }
        return realAdd.call(this, child);
      });
      await bridge.onDeviceChange(withBattery);
      expect(bridge.devices.has('light-id')).to.equal(false);
      expect(root.deleted).to.equal(true);
      expect(bridge.reservedNumbers.get('light-id')).to.deep.equal({
        light: root.number,
        'light-light-1': children[0].number,
      });

      add.restore();
      await bridge.onDeviceChange(withBattery);
      const rebuilt = bridge.devices.get('light-id').built;
      expect(rebuilt.root.number).to.equal(root.number);
      expect(rebuilt.children[0].number).to.equal(children[0].number);
      expect(bridge.reservedNumbers.size).to.equal(0);
    });

    it('should forget the endpoint numbers kept for a device that left Gladys', async () => {
      bridge.reservedNumbers.set('light-id', { light: 2 });
      bridge.reservedNumbers.set('gone-id', { gone: 9 });
      await bridge.onDeviceDelete(light);
      await bridge.saveConfig({ exposureMode: 'all', exposedDevices: [] });
      expect(bridge.reservedNumbers.size).to.equal(0);
    });

    it('should erase a device taken off the bridge once it is deleted from Gladys', async () => {
      const { root, children } = bridge.devices.get('light-id').built;
      await bridge.onDeviceChange({ ...light, features: [] });
      expect(root.closed).to.equal(true);
      await bridge.onDeviceDelete(light);
      expect(matter.server.nodeStore.erased).to.deep.equal([{ id: 'light', owner: 'aggregator' }]);
      // A new device under the same selector does not inherit its endpoint numbers.
      await bridge.onDeviceChange({ ...light, id: 'new-light-id' });
      const recreated = bridge.devices.get('new-light-id').built;
      expect(recreated.root.number).to.not.equal(root.number);
      expect(recreated.children[0].number).to.not.equal(children[0].number);
    });

    it('should erase a device taken off the bridge that left Gladys while syncing', async () => {
      variables[VARIABLES.EXPOSURE_MODE] = 'selection';
      variables[VARIABLES.EXPOSED_DEVICES] = '["sensor"]';
      await bridge.onDeviceChange(light);
      devices = [sensor];
      await bridge.saveConfig({ exposureMode: 'selection', exposedDevices: ['sensor'] });
      expect(matter.server.nodeStore.erased).to.deep.equal([{ id: 'light', owner: 'aggregator' }]);
    });

    it('should erase a device deleted while the bridge was stopped on the next start', async () => {
      await bridge.onDeviceChange({ ...light, features: [] });
      await bridge.stop();
      await bridge.forgetDevice('light-id', 'light');
      expect(matter.server.nodeStore.erased).to.deep.equal([]);
      devices = [sensor];
      await bridge.start();
      expect(matter.server.nodeStore.erased).to.deep.equal([{ id: 'light', owner: 'aggregator' }]);
    });

    it('should erase, after a restart, a device taken off the bridge then deleted from Gladys', async () => {
      const offBridge = { ...light, features: [] };
      devices = [offBridge, sensor];
      await bridge.onDeviceChange(offBridge);
      // Gladys restarts: nothing in memory tells the light was taken off the bridge.
      await bridge.stop();
      await bridge.start();
      expect(matter.server.nodeStore.erased).to.deep.equal([]);
      await bridge.onDeviceDelete(light);
      expect(matter.server.nodeStore.erased).to.deep.equal([{ id: 'light', owner: 'aggregator' }]);
    });

    it('should erase on the next sync the endpoints an erase failed for', async () => {
      await bridge.onDeviceChange({ ...light, features: [] });
      const { eraseStoreForEndpoint } = matter.server.nodeStore.endpointStores;
      matter.server.nodeStore.endpointStores.eraseStoreForEndpoint = sinon.stub().rejects(new Error('storage'));
      await bridge.onDeviceDelete(light);
      expect(matter.server.nodeStore.erased).to.deep.equal([]);
      matter.server.nodeStore.endpointStores.eraseStoreForEndpoint = eraseStoreForEndpoint;
      devices = [sensor];
      await bridge.saveConfig({ exposureMode: 'all', exposedDevices: [] });
      expect(matter.server.nodeStore.erased).to.deep.equal([{ id: 'light', owner: 'aggregator' }]);
    });

    it('should leave the stored endpoints alone when the storage cannot be read', async () => {
      await bridge.onDeviceChange({ ...light, features: [] });
      matter.server.nodeStore.endpointStores.storeForEndpoint = () => {
        throw new Error('storage closed');
      };
      devices = [sensor];
      await bridge.saveConfig({ exposureMode: 'all', exposedDevices: [] });
      expect(matter.server.nodeStore.erased).to.deep.equal([]);
      expect(Array.from(bridge.devices.keys())).to.deep.equal(['sensor-id']);
    });

    it('should survive an endpoint failing to be removed', async () => {
      sinon.stub(bridge.devices.get('light-id').built.root, 'close').rejects(new Error('busy'));
      await bridge.removeDevice('light-id');
      expect(bridge.devices.has('light-id')).to.equal(false);
      sinon.stub(bridge.devices.get('sensor-id').built.root, 'delete').rejects(new Error('busy'));
      await bridge.removeDevice('sensor-id', { forget: true });
      expect(bridge.devices.has('sensor-id')).to.equal(false);
    });

    it('should ignore device changes once stopped', async () => {
      await bridge.stop();
      await bridge.syncDevice(light);
      expect(bridge.devices.size).to.equal(0);
    });

    it('should keep synchronizing the other devices when one fails', async () => {
      const other = { ...light, id: 'other-id', selector: 'other' };
      devices = [light, other, sensor];
      const upsertDevice = bridge.upsertDevice.bind(bridge);
      sinon.stub(bridge, 'upsertDevice').callsFake(async (device) => {
        if (device.id !== 'sensor-id') {
          throw new Error('broken');
        }
        return upsertDevice(device);
      });
      await bridge.saveConfig({ exposureMode: 'selection', exposedDevices: ['light', 'other'] });
      // The light keeps the endpoints it had, the other one was never on the bridge, and the sensor
      // taken out of the selection is removed all the same.
      expect(Array.from(bridge.devices.keys())).to.deep.equal(['light-id']);
    });

    it('should keep going after a failing change', async () => {
      await bridge.enqueue(async () => {
        throw new Error('boom');
      });
      let ran = false;
      await bridge.enqueue(async () => {
        ran = true;
      });
      expect(ran).to.equal(true);
    });
  });

  describe('isMatterbridgeEnabled', () => {
    it('should read the state of the Matterbridge integration', async () => {
      expect(await bridge.isMatterbridgeEnabled()).to.equal(false);
      matterbridgeEnabled = true;
      expect(await bridge.isMatterbridgeEnabled()).to.equal(true);
      sinon.assert.calledWith(gladys.service.getService, 'matterbridge');
    });

    it('should tell the Matterbridge integration is not enabled when it is not loaded', async () => {
      gladys.service.getService = sinon.stub().returns(null);
      expect(await bridge.isMatterbridgeEnabled()).to.equal(false);
      gladys.service.getService = sinon.stub().returns({});
      expect(await bridge.isMatterbridgeEnabled()).to.equal(false);
    });
  });

  describe('getCompatibleDevices', () => {
    it('should list the devices the bridge can expose', async () => {
      devices = [light, { ...sensor, features: [...sensor.features, feature('b', 'battery', 'integer')] }, unsupported];
      expect(await bridge.getCompatibleDevices()).to.deep.equal([
        { name: 'Light', selector: 'light', functions: ['light'] },
        { name: 'Sensor', selector: 'sensor', functions: ['temperature', 'humidity', 'battery'] },
      ]);
    });
  });

  describe('getStatus', () => {
    it('should tell the bridge has IPv6 with a link-local address only', async () => {
      await bridge.getStatus();
      sinon.assert.calledWithExactly(checkIpv6, undefined, { allowLinkLocal: true });
    });

    it('should not describe a bridge still starting as running', async () => {
      let statusWhileStarting;
      const { start } = matter.server;
      matter.server.start = async () => {
        statusWhileStarting = await bridge.getStatus();
        return start();
      };
      await bridge.start();
      expect(statusWhileStarting).to.include({
        running: false,
        commissioned: false,
        qrPairingCode: null,
        manualPairingCode: null,
      });
      expect((await bridge.getStatus()).running).to.equal(true);
    });

    it('should describe a running bridge whose pairing codes are not ready', async () => {
      await bridge.start();
      delete matter.server.state.commissioning.pairingCodes;
      expect(await bridge.getStatus()).to.include({ running: true, qrPairingCode: null, manualPairingCode: null });
    });

    it('should describe a stopped bridge', async () => {
      variables[VARIABLES.ENABLED] = 'false';
      checkIpv6.returns({ hasIpv6: false, ipv6Interfaces: [] });
      expect(await bridge.getStatus()).to.deep.equal({
        enabled: false,
        hasIpv6: false,
        matterbridgeEnabled: false,
        port: 5540,
        running: false,
        error: null,
        errorCode: null,
        exposureMode: 'all',
        exposedDevices: [],
        exposedCount: 0,
        commissioned: false,
        qrPairingCode: null,
        manualPairingCode: null,
        fabrics: [],
      });
      checkIpv6.returns({ hasIpv6: true, ipv6Interfaces: [] });
    });

    it('should describe a running bridge without leaking fabric keys', async () => {
      await bridge.start();
      const status = await bridge.getStatus();
      expect(status).to.include({
        enabled: true,
        hasIpv6: true,
        running: true,
        exposedCount: 2,
        commissioned: true,
        qrPairingCode: 'MT:QR',
        manualPairingCode: '12345678901',
      });
      expect(status.fabrics).to.deep.equal([{ fabricIndex: 1, label: 'Apple Home', vendorId: 4937 }]);
    });
  });

  describe('setEnabled', () => {
    it('should turn the bridge on', async () => {
      variables[VARIABLES.ENABLED] = 'false';
      const status = await bridge.setEnabled(true);
      expect(variables[VARIABLES.ENABLED]).to.equal('true');
      expect(status.enabled).to.equal(true);
      expect(status.running).to.equal(true);
    });

    it('should refuse to turn the bridge on while the Matterbridge integration is enabled', async () => {
      variables[VARIABLES.ENABLED] = 'false';
      matterbridgeEnabled = true;
      await expect(bridge.setEnabled(true)).to.be.rejectedWith(ConflictError);
      expect(variables[VARIABLES.ENABLED]).to.equal('false');
      expect(bridge.server).to.equal(null);
    });

    it('should turn the bridge off while the Matterbridge integration is enabled', async () => {
      matterbridgeEnabled = true;
      const status = await bridge.setEnabled(false);
      expect(variables[VARIABLES.ENABLED]).to.equal('false');
      expect(status.enabled).to.equal(false);
    });

    it('should turn the bridge off', async () => {
      await bridge.start();
      const status = await bridge.setEnabled(false);
      expect(variables[VARIABLES.ENABLED]).to.equal('false');
      expect(status.running).to.equal(false);
      expect(matter.server.closed).to.equal(true);
    });
  });

  describe('saveConfig', () => {
    it('should reject invalid settings', async () => {
      const valid = { exposureMode: 'all', exposedDevices: [] };
      await expect(bridge.saveConfig({ ...valid, exposureMode: 'some' })).to.be.rejectedWith(BadParameters);
      await expect(bridge.saveConfig({ ...valid, exposedDevices: 'light' })).to.be.rejectedWith(BadParameters);
      await expect(bridge.saveConfig({ ...valid, exposedDevices: [1] })).to.be.rejectedWith(BadParameters);
      sinon.assert.notCalled(gladys.variable.setValue);
    });

    it('should save the selection of a stopped bridge without starting it', async () => {
      variables[VARIABLES.ENABLED] = 'false';
      const status = await bridge.saveConfig({ exposureMode: 'selection', exposedDevices: ['light'] });
      expect(variables[VARIABLES.EXPOSED_DEVICES]).to.equal('["light"]');
      expect(variables[VARIABLES.EXPOSURE_MODE]).to.equal('selection');
      expect(variables[VARIABLES.ENABLED]).to.equal('false');
      expect(status.running).to.equal(false);
    });

    it('should put the previous selection back when the mode cannot be saved', async () => {
      variables[VARIABLES.EXPOSED_DEVICES] = '["sensor"]';
      const { setValue } = gladys.variable;
      gladys.variable.setValue = sinon.stub().callsFake(async (name, value) => {
        if (name === VARIABLES.EXPOSURE_MODE) {
          throw new Error('database locked');
        }
        return setValue(name, value);
      });
      await expect(bridge.saveConfig({ exposureMode: 'selection', exposedDevices: ['light'] })).to.be.rejectedWith(
        'database locked',
      );
      expect(variables[VARIABLES.EXPOSED_DEVICES]).to.equal('["sensor"]');
      expect(variables).to.not.have.property(VARIABLES.EXPOSURE_MODE);
    });

    it('should remove a selection that did not exist when the mode cannot be saved', async () => {
      gladys.variable.setValue = sinon.stub().callsFake(async (name, value) => {
        if (name === VARIABLES.EXPOSURE_MODE) {
          throw new Error('database locked');
        }
        variables[name] = value;
      });
      await expect(bridge.saveConfig({ exposureMode: 'selection', exposedDevices: ['light'] })).to.be.rejectedWith(
        'database locked',
      );
      expect(variables).to.not.have.property(VARIABLES.EXPOSED_DEVICES);
      sinon.assert.calledWith(gladys.variable.destroy, VARIABLES.EXPOSED_DEVICES, SERVICE_ID);
    });

    it('should not sync a bridge stopped by a stop queued before the save', async () => {
      await bridge.start();
      const syncAll = sinon.spy(bridge, 'syncAll');
      // A change still running holds the stop in the queue while the configuration is saved.
      let release;
      const gate = new Promise((resolve) => {
        release = resolve;
      });
      const busy = bridge.enqueue(() => gate);
      const stopped = bridge.stop();
      const saved = bridge.saveConfig({ exposureMode: 'selection', exposedDevices: ['sensor'] });
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      release();
      const [status] = await Promise.all([saved, busy, stopped]);
      sinon.assert.notCalled(syncAll);
      expect(status.running).to.equal(false);
    });

    it('should apply a new selection to a running bridge', async () => {
      await bridge.start();
      const status = await bridge.saveConfig({ exposureMode: 'selection', exposedDevices: ['sensor'] });
      expect(Array.from(bridge.devices.keys())).to.deep.equal(['sensor-id']);
      expect(status.exposedCount).to.equal(1);
    });
  });

  describe('port', () => {
    it('should listen on the port the environment gives', async () => {
      process.env.MATTER_BRIDGE_PORT = '5550';
      await bridge.start();
      expect(matter.server.options.network).to.deep.equal({ port: 5550 });
      expect((await bridge.getStatus()).port).to.equal(5550);
    });

    it('should leave Matterbridge alone once moved to another port', async () => {
      matterbridgeEnabled = true;
      expect(await bridge.holdsMatterPort()).to.equal(true);
      expect(await bridge.isMatterbridgeEnabled()).to.equal(true);
      process.env.MATTER_BRIDGE_PORT = '5550';
      expect(await bridge.holdsMatterPort()).to.equal(false);
      expect(await bridge.isMatterbridgeEnabled()).to.equal(false);
      await bridge.setEnabled(true);
      expect(bridge.online).to.equal(true);
    });
  });

  describe('backup', () => {
    it('should restore the last backup into an empty storage before starting', async () => {
      backup.isStorageEmpty.resolves(true);
      variables[VARIABLES.BACKUP] = 'YmFja3Vw';
      await bridge.start();
      sinon.assert.calledOnceWithExactly(backup.restoreBackup, '/var/lib/gladysassistant/matter-bridge', 'YmFja3Vw');
      sinon.assert.callOrder(backup.restoreBackup, fse.ensureDir);
      expect(bridge.online).to.equal(true);
    });

    it('should not restore anything without a backup, or into a storage that is not empty', async () => {
      backup.isStorageEmpty.resolves(true);
      await bridge.start();
      await bridge.stop();
      backup.isStorageEmpty.resolves(false);
      variables[VARIABLES.BACKUP] = 'YmFja3Vw';
      await bridge.start();
      sinon.assert.notCalled(backup.restoreBackup);
      expect(bridge.online).to.equal(true);
    });

    it('should not start from a backup that cannot be restored', async () => {
      backup.isStorageEmpty.resolves(true);
      backup.restoreBackup.rejects(new Error('corrupted archive'));
      variables[VARIABLES.BACKUP] = 'YmFja3Vw';
      await bridge.start();
      expect(bridge.server).to.equal(null);
      expect(bridge.lastError).to.equal('corrupted archive');
    });

    it('should back up the storage of a paired bridge, while it keeps running', async () => {
      await bridge.start();
      await bridge.backup();
      sinon.assert.calledOnceWithExactly(backup.createBackup, '/var/lib/gladysassistant/matter-bridge');
      expect(variables[VARIABLES.BACKUP]).to.equal('YmFja3Vw');
      expect(matter.server.closed).to.equal(false);
      expect(bridge.online).to.equal(true);
    });

    it('should not back up a bridge that is not running, not paired or being paired', async () => {
      await bridge.backup();
      await bridge.start();
      matter.server.commissioner.isFailsafeArmed = true;
      await bridge.backup();
      matter.server.env.services.clear();
      matter.server.state.commissioning.commissioned = false;
      await bridge.backup();
      sinon.assert.notCalled(backup.createBackup);
    });

    it('should report a failed backup, and keep the bridge running', async () => {
      await bridge.start();
      backup.createBackup.rejects(new Error('disk full'));
      let error;
      try {
        await bridge.backup();
      } catch (e) {
        error = e;
      }
      expect(error.message).to.equal('disk full');
      expect(variables[VARIABLES.BACKUP]).to.equal(undefined);
      expect(bridge.online).to.equal(true);
    });

    it('should forget the backup on reset, before the storage', async () => {
      variables[VARIABLES.BACKUP] = 'YmFja3Vw';
      await bridge.start();
      await bridge.reset();
      expect(variables[VARIABLES.BACKUP]).to.equal(undefined);
      sinon.assert.callOrder(gladys.variable.destroy.withArgs(VARIABLES.BACKUP), fse.remove);
    });

    it('should forget the backup once the last ecosystem removed the bridge', async () => {
      variables[VARIABLES.BACKUP] = 'YmFja3Vw';
      await bridge.start();
      matter.server.lifecycle.decommissioned.emit({});
      await bridge.queue;
      expect(variables[VARIABLES.BACKUP]).to.equal(undefined);
    });

    it('should back the pairings up a minute after an ecosystem was added or removed', async () => {
      const clock = sinon.useFakeTimers();
      try {
        await bridge.start();
        const backupStub = sinon.stub(bridge, 'backup').resolves();
        matter.server.events.commissioning.fabricsChanged.emit(2, 'added');
        clock.tick(30 * 1000);
        matter.server.events.commissioning.fabricsChanged.emit(2, 'updated');
        clock.tick(59 * 1000);
        sinon.assert.notCalled(backupStub);
        clock.tick(1000);
        sinon.assert.calledOnce(backupStub);
        backupStub.rejects(new Error('disk full'));
        matter.server.events.commissioning.fabricsChanged.emit(3, 'added');
        clock.tick(60 * 1000);
        await Promise.resolve();
        sinon.assert.calledTwice(backupStub);
        matter.server.events.commissioning.fabricsChanged.emit(3, 'deleted');
        await bridge.stop();
        clock.tick(60 * 1000);
        sinon.assert.calledTwice(backupStub);
      } finally {
        clock.restore();
      }
    });
  });

  describe('commissioning window', () => {
    let enterCommissionableMode;

    beforeEach(async () => {
      await bridge.start();
      matter.server.state.commissioning.commissioned = false;
      matter.server.commissioner.windowStatus = 0;
      enterCommissionableMode = sinon.stub(matter.server.agent.commissioning, 'enterCommissionableMode').resolves();
    });

    it('should open the window again when the page reads the status of a bridge waiting for a pairing', async () => {
      const status = await bridge.getStatus();
      sinon.assert.calledOnce(enterCommissionableMode);
      expect(status.manualPairingCode).to.equal('12345678901');
    });

    it('should open the window when the node has no commissioner yet', async () => {
      matter.server.env.services.clear();
      await bridge.ensureCommissionable();
      sinon.assert.calledOnce(enterCommissionableMode);
    });

    it('should leave an open window, a pairing in progress and a paired bridge alone', async () => {
      matter.server.commissioner.windowStatus = 1;
      await bridge.ensureCommissionable();
      matter.server.commissioner.windowStatus = 0;
      matter.server.commissioner.isFailsafeArmed = true;
      await bridge.ensureCommissionable();
      matter.server.commissioner.isFailsafeArmed = false;
      matter.server.state.commissioning.commissioned = true;
      await bridge.ensureCommissionable();
      sinon.assert.notCalled(enterCommissionableMode);
    });

    it('should leave a node being factory-reset, or just paired, alone', async () => {
      matter.server.lifecycle.isOnline = false;
      await bridge.ensureCommissionable();
      matter.server.lifecycle.isOnline = true;
      matter.server.fabricManager.fabrics = [{ fabricIndex: 1 }];
      await bridge.ensureCommissionable();
      sinon.assert.notCalled(enterCommissionableMode);
    });

    it('should not open the window again sooner than every 15 minutes', async () => {
      const clock = sinon.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
      try {
        await bridge.ensureCommissionable();
        await bridge.ensureCommissionable();
        sinon.assert.calledOnce(enterCommissionableMode);
        clock.tick(15 * 60 * 1000);
        await bridge.ensureCommissionable();
        sinon.assert.calledTwice(enterCommissionableMode);
      } finally {
        clock.restore();
      }
    });

    it('should describe a bridge stopped while its window was checked', async () => {
      enterCommissionableMode.callsFake(async () => {
        await bridge.stopNow();
      });
      const status = await bridge.getStatus();
      expect(status).to.include({ running: false, manualPairingCode: null });
    });

    it('should leave a stopped bridge alone', async () => {
      await bridge.stop();
      await bridge.ensureCommissionable();
      sinon.assert.notCalled(enterCommissionableMode);
    });

    it('should survive a window that cannot be opened', async () => {
      enterCommissionableMode.rejects(new Error('administrator window open'));
      await bridge.ensureCommissionable();
      sinon.assert.calledOnce(enterCommissionableMode);
    });

    it('should survive a node closing while its window is checked', async () => {
      matter.server.env.has = () => {
        throw new Error('environment closed');
      };
      await bridge.ensureCommissionable();
      sinon.assert.notCalled(enterCommissionableMode);
    });

    it('should check the window every hour while the bridge runs', async () => {
      await bridge.stop();
      const clock = sinon.useFakeTimers();
      try {
        await bridge.start();
        matter.server.state.commissioning.commissioned = false;
        const ensureCommissionable = sinon.stub(bridge, 'ensureCommissionable').resolves();
        clock.tick(60 * 60 * 1000);
        sinon.assert.calledOnce(ensureCommissionable);
        await bridge.stop();
        clock.tick(60 * 60 * 1000);
        sinon.assert.calledOnce(ensureCommissionable);
      } finally {
        clock.restore();
      }
    });
  });

  describe('factory reset by matter.js', () => {
    beforeEach(async () => {
      await bridge.start();
    });

    it('should rebuild every device once the node removed from its last ecosystem is online again', async () => {
      bridge.reservedNumbers.set('closed-id', { closed: 9 });
      const before = bridge.devices.get('light-id').built;
      matter.server.lifecycle.decommissioned.emit({});
      matter.server.lifecycle.online.emit({});
      await bridge.queue;
      const after = bridge.devices.get('light-id').built;
      expect(after).to.not.equal(before);
      expect(before.root.deleted).to.equal(true);
      expect(bridge.devices.size).to.equal(2);
      // The reset erased the storage: nothing is kept for the devices off the bridge.
      expect(bridge.reservedNumbers.size).to.equal(0);
      // The new endpoints are bound: Gladys states reach them.
      await bridge.onTriggerCheck({ type: EVENTS.DEVICE.NEW_STATE, device_feature: 'light-binary', last_value: 0 });
      expect(after.children[0].state.onOff.onOff).to.equal(false);
    });

    it('should not rebuild anything when the node goes online without a reset', async () => {
      const before = bridge.devices.get('light-id').built;
      matter.server.lifecycle.online.emit({});
      await bridge.queue;
      expect(bridge.devices.get('light-id').built).to.equal(before);
    });

    it('should not rebuild the devices of a node that was stopped meanwhile', async () => {
      const { server } = bridge;
      const syncAll = sinon.spy(bridge, 'syncAll');
      await bridge.rebuildAll({});
      await bridge.stop();
      await bridge.rebuildAll(server);
      sinon.assert.notCalled(syncAll);
      expect(server.lifecycle.online.handlers.size).to.equal(0);
      expect(server.lifecycle.decommissioned.handlers.size).to.equal(0);
    });
  });
});

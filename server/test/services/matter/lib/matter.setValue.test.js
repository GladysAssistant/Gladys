const sinon = require('sinon').createSandbox();
const { assert: chaiAssert } = require('chai');

const { fake, assert } = sinon;

// eslint-disable-next-line import/no-unresolved
const { FanControl, DoorLock } = require('@matter/main/clusters');

const MatterHandler = require('../../../../services/matter/lib');
const {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  COVER_STATE,
  AC_MODE,
  FAN_MODE,
  FAN_AIRFLOW_DIRECTION,
  LOCK,
} = require('../../../../utils/constants');

/**
 * @description Build a disconnected node mock that connects synchronously when connect() is called.
 * @returns {object} The node mock properties.
 * @example
 * const node = { ...createDisconnectedNode(), getDevices };
 */
function createDisconnectedNode() {
  return {
    isConnected: false,
    connect() {
      this.isConnected = true;
    },
    events: {
      stateChanged: {
        on: fake(),
        off: fake(),
      },
    },
  };
}

describe('Matter.setValue', () => {
  let matterHandler;

  beforeEach(() => {
    const gladys = {
      job: {
        wrapper: fake.returns(null),
      },
    };
    const MatterMain = {};
    const ProjectChipMatter = {};

    matterHandler = new MatterHandler(gladys, MatterMain, ProjectChipMatter, 'service-1');
  });

  it('should refuse a command to a bridged device its bridge can not reach', async () => {
    const onOff = { on: fake.resolves(null) };
    const bridgedDevice = {
      number: 3,
      getClusterClientById: () => onOff,
      getChildEndpoints: () => [],
    };
    matterHandler.nodesMap.set(12345n, {
      ...createDisconnectedNode(),
      getDevices: fake.returns([{ number: 1, getChildEndpoints: () => [bridgedDevice] }]),
    });
    matterHandler.unreachableDevicePaths.set('12345', new Set(['1:child_endpoint:3']));
    const promise = matterHandler.setValue(
      { external_id: 'matter:12345:1:child_endpoint:3' },
      { external_id: 'matter:12345:1:child_endpoint:3:6', type: 'binary' },
      1,
    );
    await chaiAssert.isRejected(promise, 'Matter: Device 1:child_endpoint:3 of node 12345 is unreachable');
    assert.notCalled(onOff.on);
  });

  it('should refuse a command to a bridged device reported unreachable while the node was connecting', async () => {
    const onOff = { on: fake.resolves(null) };
    const bridgedDevice = {
      number: 3,
      getClusterClientById: () => onOff,
      getChildEndpoints: () => [],
    };
    const node = {
      ...createDisconnectedNode(),
      getDevices: fake.returns([{ number: 1, getChildEndpoints: () => [bridgedDevice] }]),
    };
    node.connect = () => {
      // the bridge reports the device unreachable as the node connects
      matterHandler.unreachableDevicePaths.set('12345', new Set(['1:child_endpoint:3']));
      node.isConnected = true;
    };
    matterHandler.nodesMap.set(12345n, node);
    const promise = matterHandler.setValue(
      { external_id: 'matter:12345:1:child_endpoint:3' },
      { external_id: 'matter:12345:1:child_endpoint:3:6', type: 'binary' },
      1,
    );
    await chaiAssert.isRejected(promise, 'Matter: Device 1:child_endpoint:3 of node 12345 is unreachable');
    assert.notCalled(onOff.on);
  });

  it('should send the command to the endpoint of the feature, not to the one of its device', async () => {
    // a power strip: one Gladys device for the product, one outlet per endpoint
    const firstOutlet = { on: fake.resolves(null), off: fake.resolves(null) };
    const secondOutlet = { on: fake.resolves(null), off: fake.resolves(null) };
    matterHandler.nodesMap.set(12345n, {
      ...createDisconnectedNode(),
      getDevices: fake.returns([
        { number: 1, getClusterClientById: () => firstOutlet, getChildEndpoints: () => [] },
        { number: 2, getClusterClientById: () => secondOutlet, getChildEndpoints: () => [] },
      ]),
    });
    await matterHandler.setValue(
      { external_id: 'matter:12345:1' },
      { external_id: 'matter:12345:2:6', type: 'binary' },
      1,
    );
    assert.calledOnce(secondOutlet.on);
    assert.notCalled(firstOutlet.on);
  });

  it('should refuse a command to an endpoint of a bridged device its bridge can not reach', async () => {
    const onOff = { on: fake.resolves(null) };
    const outlet = { number: 5, getClusterClientById: () => onOff, getChildEndpoints: () => [] };
    const bridgedDevice = { number: 3, getChildEndpoints: () => [outlet] };
    matterHandler.nodesMap.set(12345n, {
      ...createDisconnectedNode(),
      getDevices: fake.returns([{ number: 1, getChildEndpoints: () => [bridgedDevice] }]),
    });
    matterHandler.unreachableDevicePaths.set('12345', new Set(['1:child_endpoint:3']));
    const promise = matterHandler.setValue(
      { external_id: 'matter:12345:1:child_endpoint:3' },
      { external_id: 'matter:12345:1:child_endpoint:3:child_endpoint:5:6', type: 'binary' },
      1,
    );
    await chaiAssert.isRejected(
      promise,
      'Matter: Device 1:child_endpoint:3:child_endpoint:5 of node 12345 is unreachable',
    );
    assert.notCalled(onOff.on);
  });

  it('should turn on a binary device', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:6',
      type: 'binary',
    };

    const value = 1;

    const clusterClients = new Map();

    const clusterClient = {
      on: fake.resolves(null),
      off: fake.resolves(null),
    };
    clusterClients.set(6, clusterClient);

    matterHandler.nodesMap.set(12345n, {
      ...createDisconnectedNode(),
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, value);
    assert.calledOnce(clusterClient.on);
    assert.notCalled(clusterClient.off);
  });
  it('should turn off a binary device', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:6',
      type: 'binary',
    };

    const value = 0;

    const clusterClients = new Map();

    const clusterClient = {
      on: fake.resolves(null),
      off: fake.resolves(null),
    };
    clusterClients.set(6, clusterClient);

    matterHandler.nodesMap.set(12345n, {
      ...createDisconnectedNode(),
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, value);
    assert.notCalled(clusterClient.on);
    assert.calledOnce(clusterClient.off);
  });
  it('should turn off a child endpoint of a binary device', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1:child_endpoint:2:child_endpoint:2',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:child_endpoint:2:child_endpoint:2:6',
      type: 'binary',
    };

    const value = 0;

    const clusterClients = new Map();

    const clusterClient = {
      on: fake.resolves(null),
      off: fake.resolves(null),
    };

    clusterClients.set(6, clusterClient);

    matterHandler.nodesMap.set(12345n, {
      ...createDisconnectedNode(),
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: () => null,
          getChildEndpoints: () => [
            {
              number: 2,
              getClusterClientById: () => null,
              getChildEndpoints: () => [
                {
                  number: 2,
                  getClusterClientById: (id) => clusterClients.get(id),
                  getChildEndpoints: () => [],
                },
              ],
            },
          ],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, value);
    assert.notCalled(clusterClient.on);
    assert.calledOnce(clusterClient.off);
  });
  it('should set the percentage of a shutter (position)', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:258:position',
      category: DEVICE_FEATURE_CATEGORIES.SHUTTER,
      type: DEVICE_FEATURE_TYPES.SHUTTER.POSITION,
    };

    const value = 80;

    const clusterClients = new Map();

    const clusterClient = {
      goToLiftPercentage: fake.resolves(null),
    };
    clusterClients.set(258, clusterClient);

    matterHandler.nodesMap.set(12345n, {
      ...createDisconnectedNode(),
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, value);
    assert.calledWith(clusterClient.goToLiftPercentage, { liftPercent100thsValue: 8000 });
  });
  it('should control of a shutter (state)', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:258:state',
      category: DEVICE_FEATURE_CATEGORIES.SHUTTER,
      type: DEVICE_FEATURE_TYPES.SHUTTER.STATE,
    };

    const clusterClients = new Map();

    const clusterClient = {
      upOrOpen: fake.resolves(null),
      downOrClose: fake.resolves(null),
      stopMotion: fake.resolves(null),
    };

    clusterClients.set(258, clusterClient);

    matterHandler.nodesMap.set(12345n, {
      ...createDisconnectedNode(),
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, COVER_STATE.OPEN);
    assert.called(clusterClient.upOrOpen);
    await matterHandler.setValue(gladysDevice, gladysFeature, COVER_STATE.CLOSE);
    assert.called(clusterClient.downOrClose);
    await matterHandler.setValue(gladysDevice, gladysFeature, COVER_STATE.STOP);
    assert.called(clusterClient.stopMotion);
  });
  it('should control a light brightness', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:8',
      category: DEVICE_FEATURE_CATEGORIES.LIGHT,
      type: DEVICE_FEATURE_TYPES.LIGHT.BRIGHTNESS,
    };

    const value = 150;

    const clusterClients = new Map();

    const clusterClient = {
      moveToLevel: fake.resolves(null),
    };
    clusterClients.set(8, clusterClient);

    const onOff = {
      on: fake.resolves(null),
    };
    clusterClients.set(6, onOff);

    matterHandler.nodesMap.set(12345n, {
      ...createDisconnectedNode(),
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, value);
    assert.calledWith(clusterClient.moveToLevel, {
      level: value,
      transitionTime: null,
      optionsMask: {
        coupleColorTempToLevel: false,
        executeIfOff: true,
      },
      optionsOverride: {},
    });
    assert.calledOnce(onOff.on);
  });
  it('should set light brightness without turning on when level is zero', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:8',
      category: DEVICE_FEATURE_CATEGORIES.LIGHT,
      type: DEVICE_FEATURE_TYPES.LIGHT.BRIGHTNESS,
    };

    const clusterClients = new Map();

    const clusterClient = {
      moveToLevel: fake.resolves(null),
    };
    clusterClients.set(8, clusterClient);

    const onOff = {
      on: fake.resolves(null),
    };
    clusterClients.set(6, onOff);

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, 0);

    assert.calledOnce(clusterClient.moveToLevel);
    assert.notCalled(onOff.on);
  });
  it('should stop a shutter', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:258:state',
      category: DEVICE_FEATURE_CATEGORIES.SHUTTER,
      type: DEVICE_FEATURE_TYPES.SHUTTER.STATE,
    };

    const clusterClient = {
      stopMotion: fake.resolves(null),
    };

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: () => clusterClient,
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, COVER_STATE.STOP);

    assert.calledOnce(clusterClient.stopMotion);
  });
  it('should ignore unknown shutter state values', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:258:state',
      category: DEVICE_FEATURE_CATEGORIES.SHUTTER,
      type: DEVICE_FEATURE_TYPES.SHUTTER.STATE,
    };

    const clusterClient = {
      upOrOpen: fake.resolves(null),
      downOrClose: fake.resolves(null),
      stopMotion: fake.resolves(null),
    };

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: () => clusterClient,
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, 99);

    assert.notCalled(clusterClient.upOrOpen);
    assert.notCalled(clusterClient.downOrClose);
    assert.notCalled(clusterClient.stopMotion);
  });
  it('should control a light color', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:768:color',
      category: DEVICE_FEATURE_CATEGORIES.LIGHT,
      type: DEVICE_FEATURE_TYPES.LIGHT.COLOR,
    };

    const value = 14090213;

    const clusterClients = new Map();

    const clusterClient = {
      moveToHueAndSaturation: fake.resolves(null),
      supportedFeatures: {
        hueSaturation: true,
      },
    };
    clusterClients.set(768, clusterClient);
    const onOff = {
      on: fake.resolves(null),
    };
    clusterClients.set(6, onOff);

    matterHandler.nodesMap.set(12345n, {
      ...createDisconnectedNode(),
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, value);
    assert.calledWith(clusterClient.moveToHueAndSaturation, {
      hue: 100,
      saturation: 41,
      transitionTime: 0,
      optionsMask: 1,
      optionsOverride: 1,
    });
    assert.calledOnce(onOff.on);
  });
  it('should control a thermostat target temperature (heating)', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:513:heating',
      category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
      type: DEVICE_FEATURE_TYPES.THERMOSTAT.TARGET_TEMPERATURE,
    };

    const value = 25;

    const clusterClients = new Map();

    const clusterClient = {
      setOccupiedHeatingSetpointAttribute: fake.resolves(null),
    };
    clusterClients.set(513, clusterClient);

    matterHandler.nodesMap.set(12345n, {
      ...createDisconnectedNode(),
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, value);
    assert.calledWith(clusterClient.setOccupiedHeatingSetpointAttribute, value * 100);
  });
  it('should control a thermostat target temperature (cooling)', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:513:cooling',
      category: DEVICE_FEATURE_CATEGORIES.AIR_CONDITIONING,
      type: DEVICE_FEATURE_TYPES.AIR_CONDITIONING.TARGET_TEMPERATURE,
    };

    const value = 25;

    const clusterClients = new Map();

    const clusterClient = {
      setOccupiedCoolingSetpointAttribute: fake.resolves(null),
    };
    clusterClients.set(513, clusterClient);

    matterHandler.nodesMap.set(12345n, {
      ...createDisconnectedNode(),
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, value);
    assert.calledWith(clusterClient.setOccupiedCoolingSetpointAttribute, value * 100);
  });
  it('should control an air conditioning mode', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      category: DEVICE_FEATURE_CATEGORIES.AIR_CONDITIONING,
      type: DEVICE_FEATURE_TYPES.AIR_CONDITIONING.MODE,
      external_id: 'matter:12345:1:513:mode',
    };

    const clusterClients = new Map();

    const clusterClient = {
      setSystemModeAttribute: fake.resolves(null),
    };
    clusterClients.set(513, clusterClient);

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, AC_MODE.HEATING);
    // Matter SystemMode Heat = 4
    assert.calledWith(clusterClient.setSystemModeAttribute, 4);
  });
  it('should return an error if the device does not support the Thermostat cluster (air conditioning mode)', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      category: DEVICE_FEATURE_CATEGORIES.AIR_CONDITIONING,
      type: DEVICE_FEATURE_TYPES.AIR_CONDITIONING.MODE,
      external_id: 'matter:12345:1:513:mode',
    };

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: () => null,
          getChildEndpoints: () => [],
        },
      ]),
    });

    const promise = matterHandler.setValue(gladysDevice, gladysFeature, AC_MODE.COOLING);
    await chaiAssert.isRejected(promise, 'Device does not support Thermostat cluster');
  });
  it('should return an error for an unsupported air conditioning mode', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      category: DEVICE_FEATURE_CATEGORIES.AIR_CONDITIONING,
      type: DEVICE_FEATURE_TYPES.AIR_CONDITIONING.MODE,
      external_id: 'matter:12345:1:513:mode',
    };

    const clusterClients = new Map();

    const clusterClient = {
      setSystemModeAttribute: fake.resolves(null),
    };
    clusterClients.set(513, clusterClient);

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    const promise = matterHandler.setValue(gladysDevice, gladysFeature, 99);
    await chaiAssert.isRejected(promise, 'Unsupported air conditioning mode: 99');
    assert.notCalled(clusterClient.setSystemModeAttribute);
  });
  it('should return an error, no node found', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:6',
      type: 'binary',
    };

    const value = 0;

    const promise = matterHandler.setValue(gladysDevice, gladysFeature, value);
    await chaiAssert.isRejected(promise, 'Node 12345 not found');
  });
  it('should return an error if the device is not found', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:6',
      type: 'binary',
    };

    const value = 0;

    matterHandler.nodesMap.set(12345n, {
      ...createDisconnectedNode(),
      getDevices: fake.returns([]),
    });

    const promise = matterHandler.setValue(gladysDevice, gladysFeature, value);
    await chaiAssert.isRejected(promise, 'No devices found for node 12345');
  });
  it('should return an error if the device does not support the OnOff cluster', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:6',
      type: 'binary',
    };

    const value = 0;

    const clusterClients = new Map();

    matterHandler.nodesMap.set(12345n, {
      ...createDisconnectedNode(),
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    const promise = matterHandler.setValue(gladysDevice, gladysFeature, value);
    await chaiAssert.isRejected(promise, 'Device does not support OnOff cluster');
  });
  it('should return an error, root device not found', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:2',
    };

    const gladysFeature = {
      external_id: 'matter:12345:2:6',
      type: 'binary',
    };

    const value = 0;

    const clusterClients = new Map();

    matterHandler.nodesMap.set(12345n, {
      ...createDisconnectedNode(),
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    const promise = matterHandler.setValue(gladysDevice, gladysFeature, value);
    await chaiAssert.isRejected(promise, 'Root device 2 not found');
  });
  it('should return an error, child endpoint not found', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1:child_endpoint:2',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:child_endpoint:2:6',
      type: 'binary',
    };

    const value = 0;

    const clusterClients = new Map();

    matterHandler.nodesMap.set(12345n, {
      ...createDisconnectedNode(),
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [
            {
              number: 1,
              getClusterClientById: (id) => clusterClients.get(id),
              getChildEndpoints: () => [],
            },
          ],
        },
      ]),
    });

    const promise = matterHandler.setValue(gladysDevice, gladysFeature, value);
    await chaiAssert.isRejected(promise, 'Device not found for path 1:child_endpoint:2');
  });
  it('should return an error when device has no child endpoints', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1:child_endpoint:2',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:child_endpoint:2:6',
      type: 'binary',
    };

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: () => null,
          getChildEndpoints: () => [],
        },
      ]),
    });

    const promise = matterHandler.setValue(gladysDevice, gladysFeature, 1);
    await chaiAssert.isRejected(promise, 'Device not found for path 1:child_endpoint:2');
  });
  it('should set fan mode', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      category: DEVICE_FEATURE_CATEGORIES.FAN,
      type: DEVICE_FEATURE_TYPES.FAN.MODE,
      external_id: `matter:12345:1:${FanControl.Complete.id}:mode`,
    };

    const clusterClient = {
      setFanModeAttribute: fake.resolves(null),
      setPercentSettingAttribute: fake.resolves(null),
      setSpeedSettingAttribute: fake.resolves(null),
      setRockSettingAttribute: fake.resolves(null),
      setWindSettingAttribute: fake.resolves(null),
      setAirflowDirectionAttribute: fake.resolves(null),
    };
    const clusterClients = new Map();
    clusterClients.set(FanControl.Complete.id, clusterClient);

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, FAN_MODE.AUTO);
    assert.calledOnceWithExactly(clusterClient.setFanModeAttribute, 5);
  });
  it('should set fan percent speed', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      category: DEVICE_FEATURE_CATEGORIES.FAN,
      type: DEVICE_FEATURE_TYPES.FAN.PERCENT,
      external_id: `matter:12345:1:${FanControl.Complete.id}:percent`,
    };

    const clusterClient = {
      setFanModeAttribute: fake.resolves(null),
      setPercentSettingAttribute: fake.resolves(null),
    };
    const clusterClients = new Map();
    clusterClients.set(FanControl.Complete.id, clusterClient);

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, 75);
    assert.calledOnceWithExactly(clusterClient.setPercentSettingAttribute, 75);
  });
  it('should set fan airflow direction', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      category: DEVICE_FEATURE_CATEGORIES.FAN,
      type: DEVICE_FEATURE_TYPES.FAN.AIRFLOW_DIRECTION,
      external_id: `matter:12345:1:${FanControl.Complete.id}:airflow-direction`,
    };

    const clusterClient = {
      setAirflowDirectionAttribute: fake.resolves(null),
    };
    const clusterClients = new Map();
    clusterClients.set(FanControl.Complete.id, clusterClient);

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, FAN_AIRFLOW_DIRECTION.REVERSE);
    assert.calledOnceWithExactly(clusterClient.setAirflowDirectionAttribute, FAN_AIRFLOW_DIRECTION.REVERSE);
  });

  it('should set fan speed, rock and wind settings', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const clusterClient = {
      setSpeedSettingAttribute: fake.resolves(null),
      setRockSettingAttribute: fake.resolves(null),
      setWindSettingAttribute: fake.resolves(null),
    };
    const clusterClients = new Map();
    clusterClients.set(FanControl.Complete.id, clusterClient);

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(
      gladysDevice,
      {
        category: DEVICE_FEATURE_CATEGORIES.FAN,
        type: DEVICE_FEATURE_TYPES.FAN.SPEED,
        external_id: `matter:12345:1:${FanControl.Complete.id}:speed`,
      },
      5,
    );
    assert.calledOnceWithExactly(clusterClient.setSpeedSettingAttribute, 5);

    await matterHandler.setValue(
      gladysDevice,
      {
        category: DEVICE_FEATURE_CATEGORIES.FAN,
        type: DEVICE_FEATURE_TYPES.FAN.ROCK_SETTING,
        external_id: `matter:12345:1:${FanControl.Complete.id}:rock`,
      },
      1,
    );
    assert.calledOnceWithExactly(clusterClient.setRockSettingAttribute, { rockLeftRight: true });

    await matterHandler.setValue(
      gladysDevice,
      {
        category: DEVICE_FEATURE_CATEGORIES.FAN,
        type: DEVICE_FEATURE_TYPES.FAN.WIND_SETTING,
        external_id: `matter:12345:1:${FanControl.Complete.id}:wind`,
      },
      2,
    );
    assert.calledOnceWithExactly(clusterClient.setWindSettingAttribute, { naturalWind: true });
  });

  it('should return an error when fan control cluster is missing', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      category: DEVICE_FEATURE_CATEGORIES.FAN,
      type: DEVICE_FEATURE_TYPES.FAN.MODE,
      external_id: `matter:12345:1:${FanControl.Complete.id}:mode`,
    };

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: () => null,
          getChildEndpoints: () => [],
        },
      ]),
    });

    const promise = matterHandler.setValue(gladysDevice, gladysFeature, FAN_MODE.LOW);
    await chaiAssert.isRejected(promise, 'Device does not support FanControl cluster');
  });

  it('should return an error for unsupported fan feature suffix', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1',
    };

    const gladysFeature = {
      category: DEVICE_FEATURE_CATEGORIES.FAN,
      type: DEVICE_FEATURE_TYPES.FAN.MODE,
      external_id: `matter:12345:1:${FanControl.Complete.id}:invalid`,
    };

    const clusterClient = {
      setFanModeAttribute: fake.resolves(null),
    };
    const clusterClients = new Map();
    clusterClients.set(FanControl.Complete.id, clusterClient);

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    const promise = matterHandler.setValue(gladysDevice, gladysFeature, 0);
    await chaiAssert.isRejected(promise, 'Unsupported FanControl feature suffix: invalid');
  });
  it('should send vacuum cleaner to dock', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1:child_endpoint:2',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:child_endpoint:2:97:dock',
      category: DEVICE_FEATURE_CATEGORIES.VACUUM_CLEANER,
      type: DEVICE_FEATURE_TYPES.VACUUM_CLEANER.DOCK,
    };

    const value = 1;

    const clusterClients = new Map();

    const rvcOperationalStateCluster = {
      goHome: fake.resolves(null),
    };
    clusterClients.set(97, rvcOperationalStateCluster);

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 1,
          getChildEndpoints: () => [
            {
              number: 2,
              getClusterClientById: (id) => clusterClients.get(id),
              getChildEndpoints: () => [],
            },
          ],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, value);
    assert.calledOnce(rvcOperationalStateCluster.goHome);
  });
  it('should throw error when dock value is not 1', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:1:child_endpoint:2',
    };

    const gladysFeature = {
      external_id: 'matter:12345:1:child_endpoint:2:97:dock',
      category: DEVICE_FEATURE_CATEGORIES.VACUUM_CLEANER,
      type: DEVICE_FEATURE_TYPES.VACUUM_CLEANER.DOCK,
    };

    const value = 0;

    const clusterClients = new Map();

    const rvcOperationalStateCluster = {
      goHome: fake.resolves(null),
    };
    clusterClients.set(97, rvcOperationalStateCluster);

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 1,
          getChildEndpoints: () => [
            {
              number: 2,
              getClusterClientById: (id) => clusterClients.get(id),
              getChildEndpoints: () => [],
            },
          ],
        },
      ]),
    });

    const promise = matterHandler.setValue(gladysDevice, gladysFeature, value);
    await chaiAssert.isRejected(promise, 'Unsupported dock command value: 0. Only value 1 (go home) is supported.');
    assert.notCalled(rvcOperationalStateCluster.goHome);
  });
  it('should change vacuum cleaner run mode', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:2',
    };

    const gladysFeature = {
      external_id: 'matter:12345:2:84',
      category: DEVICE_FEATURE_CATEGORIES.VACUUM_CLEANER,
      type: DEVICE_FEATURE_TYPES.VACUUM_CLEANER.RUN_MODE,
    };

    const value = 1;

    const clusterClients = new Map();

    const rvcRunModeCluster = {
      changeToMode: fake.resolves(null),
    };
    clusterClients.set(84, rvcRunModeCluster);

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 2,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, value);
    assert.calledOnceWithExactly(rvcRunModeCluster.changeToMode, { newMode: 1 });
  });
  it('should change vacuum cleaner clean mode', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:2',
    };

    const gladysFeature = {
      external_id: 'matter:12345:2:85',
      category: DEVICE_FEATURE_CATEGORIES.VACUUM_CLEANER,
      type: DEVICE_FEATURE_TYPES.VACUUM_CLEANER.CLEAN_MODE,
    };

    const value = 2;

    const clusterClients = new Map();

    const rvcCleanModeCluster = {
      changeToMode: fake.resolves(null),
    };
    clusterClients.set(85, rvcCleanModeCluster);

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 2,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    await matterHandler.setValue(gladysDevice, gladysFeature, value);
    assert.calledOnceWithExactly(rvcCleanModeCluster.changeToMode, { newMode: 2 });
  });
  it('should throw error when RvcOperationalState cluster is not available for dock', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:2',
    };

    const gladysFeature = {
      external_id: 'matter:12345:2:97:dock',
      category: DEVICE_FEATURE_CATEGORIES.VACUUM_CLEANER,
      type: DEVICE_FEATURE_TYPES.VACUUM_CLEANER.DOCK,
    };

    const value = 1;

    const clusterClients = new Map();

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 2,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    const promise = matterHandler.setValue(gladysDevice, gladysFeature, value);
    await chaiAssert.isRejected(promise, 'Device does not support RvcOperationalState cluster');
  });
  it('should throw error when RvcRunMode cluster is not available', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:2',
    };

    const gladysFeature = {
      external_id: 'matter:12345:2:84',
      category: DEVICE_FEATURE_CATEGORIES.VACUUM_CLEANER,
      type: DEVICE_FEATURE_TYPES.VACUUM_CLEANER.RUN_MODE,
    };

    const value = 1;

    const clusterClients = new Map();

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 2,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    const promise = matterHandler.setValue(gladysDevice, gladysFeature, value);
    await chaiAssert.isRejected(promise, 'Device does not support RvcRunMode cluster');
  });
  it('should throw error when RvcCleanMode cluster is not available', async () => {
    const gladysDevice = {
      external_id: 'matter:12345:2',
    };

    const gladysFeature = {
      external_id: 'matter:12345:2:85',
      category: DEVICE_FEATURE_CATEGORIES.VACUUM_CLEANER,
      type: DEVICE_FEATURE_TYPES.VACUUM_CLEANER.CLEAN_MODE,
    };

    const value = 1;

    const clusterClients = new Map();

    matterHandler.nodesMap.set(12345n, {
      isConnected: true,
      getDevices: fake.returns([
        {
          number: 2,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    });

    const promise = matterHandler.setValue(gladysDevice, gladysFeature, value);
    await chaiAssert.isRejected(promise, 'Device does not support RvcCleanMode cluster');
  });

  const buildLockNode = (clusterClients) => ({
    isConnected: true,
    getDevices: fake.returns([
      {
        number: 1,
        getClusterClientById: (id) => clusterClients.get(id),
        getChildEndpoints: () => [],
      },
    ]),
  });

  const lockGladysDevice = { external_id: 'matter:12345:1' };
  const lockGladysFeature = {
    external_id: 'matter:12345:1:257:lock',
    category: DEVICE_FEATURE_CATEGORIES.LOCK,
    type: DEVICE_FEATURE_TYPES.LOCK.BINARY,
  };

  it('should lock a door lock', async () => {
    const clusterClients = new Map();
    const doorLock = {
      lockDoor: fake.resolves(null),
      unlockDoor: fake.resolves(null),
    };
    clusterClients.set(DoorLock.Complete.id, doorLock);
    matterHandler.nodesMap.set(12345n, buildLockNode(clusterClients));

    await matterHandler.setValue(lockGladysDevice, lockGladysFeature, LOCK.ACTION.LOCK);

    assert.calledOnceWithExactly(doorLock.lockDoor, {});
    assert.notCalled(doorLock.unlockDoor);
  });

  it('should unlock a door lock', async () => {
    const clusterClients = new Map();
    const doorLock = {
      lockDoor: fake.resolves(null),
      unlockDoor: fake.resolves(null),
    };
    clusterClients.set(DoorLock.Complete.id, doorLock);
    matterHandler.nodesMap.set(12345n, buildLockNode(clusterClients));

    await matterHandler.setValue(lockGladysDevice, lockGladysFeature, LOCK.ACTION.UNLOCK);

    assert.calledOnceWithExactly(doorLock.unlockDoor, {});
    assert.notCalled(doorLock.lockDoor);
  });

  it('should not send an OnOff command for a lock binary feature', async () => {
    const clusterClients = new Map();
    const onOff = {
      on: fake.resolves(null),
      off: fake.resolves(null),
    };
    const doorLock = {
      lockDoor: fake.resolves(null),
      unlockDoor: fake.resolves(null),
    };
    clusterClients.set(6, onOff);
    clusterClients.set(DoorLock.Complete.id, doorLock);
    matterHandler.nodesMap.set(12345n, buildLockNode(clusterClients));

    await matterHandler.setValue(lockGladysDevice, lockGladysFeature, LOCK.ACTION.LOCK);

    assert.notCalled(onOff.on);
    assert.notCalled(onOff.off);
    assert.calledOnce(doorLock.lockDoor);
  });

  it('should throw an error for an unsupported lock command value', async () => {
    const clusterClients = new Map();
    const doorLock = {
      lockDoor: fake.resolves(null),
      unlockDoor: fake.resolves(null),
    };
    clusterClients.set(DoorLock.Complete.id, doorLock);
    matterHandler.nodesMap.set(12345n, buildLockNode(clusterClients));

    const promise = matterHandler.setValue(lockGladysDevice, lockGladysFeature, 2);
    await chaiAssert.isRejected(promise, 'Unsupported lock command value: 2');
  });

  it('should lock a door lock with a string command value', async () => {
    const clusterClients = new Map();
    const doorLock = {
      lockDoor: fake.resolves(null),
      unlockDoor: fake.resolves(null),
    };
    clusterClients.set(DoorLock.Complete.id, doorLock);
    matterHandler.nodesMap.set(12345n, buildLockNode(clusterClients));

    await matterHandler.setValue(lockGladysDevice, lockGladysFeature, '1');

    assert.calledOnceWithExactly(doorLock.lockDoor, {});
    assert.notCalled(doorLock.unlockDoor);
  });

  [null, '', false, 'unlock'].forEach((invalidValue) => {
    it(`should throw an error and send no command for the lock command value ${JSON.stringify(
      invalidValue,
    )}`, async () => {
      const clusterClients = new Map();
      const doorLock = {
        lockDoor: fake.resolves(null),
        unlockDoor: fake.resolves(null),
      };
      clusterClients.set(DoorLock.Complete.id, doorLock);
      matterHandler.nodesMap.set(12345n, buildLockNode(clusterClients));

      const promise = matterHandler.setValue(lockGladysDevice, lockGladysFeature, invalidValue);
      await chaiAssert.isRejected(promise, 'Unsupported lock command value');
      assert.notCalled(doorLock.lockDoor);
      assert.notCalled(doorLock.unlockDoor);
    });
  });

  it('should throw an error when the DoorLock cluster is not available', async () => {
    const clusterClients = new Map();
    matterHandler.nodesMap.set(12345n, buildLockNode(clusterClients));

    const promise = matterHandler.setValue(lockGladysDevice, lockGladysFeature, LOCK.ACTION.LOCK);
    await chaiAssert.isRejected(promise, 'Device does not support DoorLock cluster');
  });

  it('should throw an error and send no command when the node stays unreachable', async () => {
    const clock = sinon.useFakeTimers();
    const clusterClients = new Map();
    const clusterClient = {
      on: fake.resolves(null),
      off: fake.resolves(null),
    };
    clusterClients.set(6, clusterClient);
    const node = {
      isConnected: false,
      connect: fake(),
      events: {
        // Already emitted once at startup in matter.js: never emitted again
        initialized: new Promise(() => {}),
        stateChanged: {
          on: fake(),
          off: fake(),
        },
      },
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    };
    matterHandler.nodesMap.set(12345n, node);

    try {
      const promise = matterHandler.setValue(
        { external_id: 'matter:12345:1' },
        { external_id: 'matter:12345:1:6', type: 'binary' },
        1,
      );
      const rejection = chaiAssert.isRejected(
        promise,
        'Matter: Node 12345 is unreachable, the command could not be sent',
      );
      await clock.tickAsync(15000);
      await rejection;
    } finally {
      clock.restore();
    }
    assert.calledOnce(node.connect);
    assert.notCalled(clusterClient.on);
    assert.calledOnce(node.events.stateChanged.off);
  });

  it('should send the command once an already initialized node reconnects', async () => {
    const clusterClients = new Map();
    const clusterClient = {
      on: fake.resolves(null),
      off: fake.resolves(null),
    };
    clusterClients.set(6, clusterClient);
    let stateObserver;
    const node = {
      isConnected: false,
      connect: fake(),
      events: {
        // Already emitted once at startup in matter.js: never emitted again
        initialized: new Promise(() => {}),
        stateChanged: {
          on: (observer) => {
            stateObserver = observer;
          },
          off: fake(),
        },
      },
      getDevices: fake.returns([
        {
          number: 1,
          getClusterClientById: (id) => clusterClients.get(id),
          getChildEndpoints: () => [],
        },
      ]),
    };
    matterHandler.nodesMap.set(12345n, node);

    const promise = matterHandler.setValue(
      { external_id: 'matter:12345:1' },
      { external_id: 'matter:12345:1:6', type: 'binary' },
      1,
    );
    await Promise.resolve();
    assert.calledOnce(node.connect);
    node.isConnected = true;
    stateObserver(0);
    await promise;
    assert.calledOnce(clusterClient.on);
  });
});

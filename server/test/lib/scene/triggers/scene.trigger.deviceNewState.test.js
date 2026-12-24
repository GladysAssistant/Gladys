const sinon = require('sinon').createSandbox();
const { expect } = require('chai');
const EventEmitter = require('events');
const Promise = require('bluebird');

const { assert, fake } = sinon;

const { EVENTS, ACTIONS } = require('../../../../utils/constants');
const SceneManager = require('../../../../lib/scene');
const StateManager = require('../../../../lib/state');
const { waitUntil } = require('../../../helpers/waitUntil');

const event = new EventEmitter();

describe('scene.triggers.deviceNewState', () => {
  let sceneManager;
  let device;

  const brain = {};

  const service = {
    getService: fake.returns({
      device: {
        subscribe: fake.returns(null),
      },
    }),
  };

  beforeEach(() => {
    const house = {
      get: fake.resolves([]),
    };

    device = {
      setValue: fake.resolves(null),
    };

    const scheduler = {
      scheduleJob: (date, callback) => {
        return {
          callback,
          date,
          cancel: () => {},
        };
      },
    };

    brain.addNamedEntity = fake.returns(null);
    brain.removeNamedEntity = fake.returns(null);

    const stateManager = new StateManager();
    stateManager.setState('deviceFeature', 'light-1', {
      last_value: 14,
    });
    sceneManager = new SceneManager(stateManager, event, device, {}, {}, house, {}, {}, {}, scheduler, brain, service);
  });

  afterEach(() => {
    sinon.reset();
  });

  it('should execute scene', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'light-1',
          value: 12,
          operator: '=',
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'light-1',
      last_value: 12,
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.calledOnce(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should execute scene when the event feature is one of the trigger device_features', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_features: ['motion-sensor-1', 'motion-sensor-2'],
          value: 1,
          operator: '=',
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'motion-sensor-2',
      last_value: 1,
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.calledOnce(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should not execute scene when the event feature is not in the trigger device_features', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_features: ['motion-sensor-1', 'motion-sensor-2'],
          value: 1,
          operator: '=',
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'motion-sensor-3',
      last_value: 1,
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.notCalled(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should start one independent timer per feature of a multi-features trigger', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_features: ['motion-sensor-1', 'motion-sensor-2'],
          value: 1,
          operator: '=',
          for_duration: 10 * 60 * 1000,
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'motion-sensor-1',
      previous_value: 0,
      last_value: 1,
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'motion-sensor-2',
      previous_value: 0,
      last_value: 1,
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.notCalled(device.setValue);
          expect(sceneManager.checkTriggersDurationTimer.size).to.equal(2);
          const timerKeys = [];
          sceneManager.checkTriggersDurationTimer.forEach((value, timeoutKey) => {
            timerKeys.push(timeoutKey);
            clearTimeout(value);
          });
          expect(timerKeys).to.have.members([
            'device.new-state.my-scene.motion-sensor-1:=:1',
            'device.new-state.my-scene.motion-sensor-2:=:1',
          ]);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should run each duration timer of a multi-features trigger independently', async () => {
    sceneManager.stateManager.setState('deviceFeature', 'motion-sensor-1', {
      last_value: 1,
    });
    sceneManager.stateManager.setState('deviceFeature', 'motion-sensor-2', {
      last_value: 1,
    });
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_features: ['motion-sensor-1', 'motion-sensor-2'],
          value: 1,
          operator: '=',
          for_duration: 0, // now
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'motion-sensor-1',
      previous_value: 0,
      last_value: 1,
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'motion-sensor-2',
      previous_value: 0,
      last_value: 1,
    });
    // Each feature schedules its own timer: when both fire, each callback re-checks the
    // state of its own feature and the scene runs once per feature.
    await waitUntil(() => device.setValue.calledTwice, { message: 'the scene to be executed twice' });
    await waitUntil(() => sceneManager.queue.length === 0, { message: 'the scene queue to be empty' });
    assert.calledTwice(device.setValue);
    expect(sceneManager.checkTriggersDurationTimer.size).to.equal(0);
  });
  it('should not execute scene, scene not active', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: false,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'light-1',
          value: 12,
          operator: '=',
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'light-1',
      last_value: 12,
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.notCalled(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should not execute scene, condition not verified', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'light-1',
          value: 12,
          operator: '=',
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'light-1',
      last_value: 14,
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.notCalled(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should not execute scene, device feature is not the same', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'light-1',
          value: 12,
          operator: '=',
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'light-2',
      last_value: 14,
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.notCalled(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should not execute scene, threshold already passed', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'light-1',
          value: 12,
          operator: '>',
          threshold_only: true,
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'light-1',
      previous_value: 14,
      last_value: 14,
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.notCalled(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should execute scene, threshold passed for the first time', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'light-1',
          value: 12,
          operator: '>',
          threshold_only: true,
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'light-1',
      previous_value: 11,
      last_value: 14,
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.calledOnce(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should start timer to check later for state and not follow current scene', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'light-1',
          value: 12,
          operator: '>',
          threshold_only: true,
          for_duration: 10 * 60 * 1000,
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'light-1',
      previous_value: 11,
      last_value: 14,
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.notCalled(device.setValue);
          expect(sceneManager.checkTriggersDurationTimer.size).to.equal(1);
          sceneManager.checkTriggersDurationTimer.forEach((value, timeoutKey) => {
            expect(timeoutKey).to.equal('device.new-state.my-scene.light-1:>:12');
            clearTimeout(value);
          });
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should start timer to check now and condition should still be valid on second call', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'light-1',
          value: 12,
          operator: '>',
          threshold_only: true,
          for_duration: 0, // now
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'light-1',
      previous_value: 11,
      last_value: 14,
    });
    // The scene is not executed synchronously: the trigger first schedules a timer,
    // and the scene is only queued when this timer fires. So we wait for the scene
    // to be executed, then for the queue to be empty, instead of waiting a fixed delay.
    await waitUntil(() => device.setValue.called, { message: 'the scene to be executed' });
    await waitUntil(() => sceneManager.queue.length === 0, { message: 'the scene queue to be empty' });
    assert.calledOnce(device.setValue);
    expect(sceneManager.checkTriggersDurationTimer.size).to.equal(0);
  });
  it('should start timer to check now and re-send new value still validating the condition', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'light-1',
          value: 12,
          operator: '>',
          threshold_only: false,
          for_duration: 5,
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'light-1',
      previous_value: 11,
      last_value: 14,
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'light-1',
      previous_value: 14,
      last_value: 14,
    });
    // Same as above: the scene is only queued when the trigger timer fires.
    await waitUntil(() => device.setValue.called, { message: 'the scene to be executed' });
    await waitUntil(() => sceneManager.queue.length === 0, { message: 'the scene queue to be empty' });
    assert.calledOnce(device.setValue);
    expect(sceneManager.checkTriggersDurationTimer.size).to.equal(0);
  });
  it('should start timer to check now and condition should not be valid on second call', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'light-1',
          value: 12,
          operator: '>',
          threshold_only: true,
          for_duration: 10, // In 10ms
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'light-1',
      previous_value: 11,
      last_value: 14,
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'light-1',
      previous_value: 14,
      last_value: 5,
    });
    // The timer is cancelled synchronously by the second event, we wait longer than
    // the trigger duration (10ms) to be sure it doesn't fire anyway.
    await Promise.delay(100);
    assert.notCalled(device.setValue);
    expect(sceneManager.checkTriggersDurationTimer.size).to.equal(0);
  });
  it('should execute scene with string value equality (text device feature like Shelly Button)', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'shelly-button-1',
          value: 'SS', // Double press event
          operator: '=',
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'shelly-button-1',
      previous_value: 'S',
      last_value: 'SS',
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.calledOnce(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should not execute scene with string value equality when value does not match', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'shelly-button-1',
          value: 'SS', // Double press event
          operator: '=',
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'shelly-button-1',
      previous_value: null,
      last_value: 'S', // Single press, not double
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.notCalled(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should execute scene with string value inequality', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'shelly-button-1',
          value: 'S', // Not single press
          operator: '!=',
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'shelly-button-1',
      previous_value: 'S',
      last_value: 'SS', // Double press, different from 'S'
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.calledOnce(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should not execute scene with string value inequality when value matches', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'shelly-button-1',
          value: 'S',
          operator: '!=',
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'shelly-button-1',
      previous_value: 'SS',
      last_value: 'S', // Same as trigger value, should not execute
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.notCalled(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should execute scene on any state change with the "changed" operator', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'thermostat-1',
          operator: 'changed',
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'thermostat-1',
      previous_value: 18,
      last_value: 21,
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.calledOnce(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should execute scene with the "changed" operator when the feature had no previous value', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'thermostat-1',
          operator: 'changed',
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'thermostat-1',
      previous_value: null,
      last_value: 21,
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.calledOnce(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should not execute scene with the "changed" operator when the device sends the same value', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'thermostat-1',
          operator: 'changed',
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'thermostat-1',
      previous_value: 21,
      last_value: 21,
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.notCalled(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should not execute scene with the "changed" operator when the event is on another feature', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_features: ['thermostat-1', 'thermostat-2'],
          operator: 'changed',
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'thermostat-3',
      previous_value: 18,
      last_value: 21,
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.notCalled(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should execute scene on any state change of one of the device_features', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_features: ['thermostat-1', 'thermostat-2'],
          operator: 'changed',
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'thermostat-2',
      previous_value: 'heating',
      last_value: 'idle',
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.calledOnce(device.setValue);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });
  it('should ignore threshold_only and for_duration with the "changed" operator', async () => {
    await sceneManager.addScene({
      selector: 'my-scene',
      active: true,
      actions: [
        [
          {
            type: ACTIONS.LIGHT.TURN_ON,
            devices: ['light-1'],
          },
        ],
      ],
      triggers: [
        {
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'thermostat-1',
          operator: 'changed',
          // Both options are hidden by the UI in "any change" mode, but a trigger saved
          // before, or written by hand, must not schedule a timer or swallow the change
          threshold_only: true,
          for_duration: 10 * 60 * 1000,
        },
      ],
    });
    sceneManager.checkTrigger({
      type: EVENTS.DEVICE.NEW_STATE,
      device_feature: 'thermostat-1',
      previous_value: 18,
      last_value: 21,
    });
    return new Promise((resolve, reject) => {
      sceneManager.queue.start(() => {
        try {
          assert.calledOnce(device.setValue);
          expect(sceneManager.checkTriggersDurationTimer.size).to.equal(0);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  });

  describe('trigger event handed to the actions', () => {
    let message;

    // One scene watching two doors, telling in a message which one started it
    const addSceneNamingItsTrigger = () =>
      sceneManager.addScene({
        selector: 'my-scene',
        active: true,
        actions: [
          [
            {
              type: ACTIONS.MESSAGE.SEND,
              user: 'pepper',
              text:
                '{{triggerEvent.device.name}} ({{triggerEvent.deviceFeature.name}}): ' +
                '{{triggerEvent.previous_value}} -> {{triggerEvent.last_value}}',
            },
          ],
        ],
        triggers: [
          {
            type: EVENTS.DEVICE.NEW_STATE,
            device_features: ['front-door-opening', 'garage-door-opening'],
            value: 0,
            operator: '=',
          },
        ],
      });

    beforeEach(() => {
      message = { sendToUser: fake.resolves(null) };
      sceneManager.message = message;
      sceneManager.stateManager.setState('deviceById', 'front-door-id', {
        id: 'front-door-id',
        name: 'Front door',
        selector: 'front-door',
      });
      sceneManager.stateManager.setState('deviceFeature', 'front-door-opening', {
        name: 'Opening',
        selector: 'front-door-opening',
        device_id: 'front-door-id',
        last_value: 0,
      });
      sceneManager.stateManager.setState('deviceById', 'garage-door-id', {
        id: 'garage-door-id',
        name: 'Garage door',
        selector: 'garage-door',
      });
      sceneManager.stateManager.setState('deviceFeature', 'garage-door-opening', {
        name: 'Opening',
        selector: 'garage-door-opening',
        device_id: 'garage-door-id',
        last_value: 0,
      });
    });

    it('should name the device and the feature that fired the trigger', async () => {
      const execute = sinon.spy(sceneManager, 'execute');
      await addSceneNamingItsTrigger();
      const newStateEvent = {
        type: EVENTS.DEVICE.NEW_STATE,
        device_feature: 'garage-door-opening',
        previous_value: 1,
        last_value: 0,
      };
      sceneManager.checkTrigger(newStateEvent);
      await waitUntil(() => message.sendToUser.called, { message: 'the message to be sent' });
      assert.calledOnce(execute);
      expect(execute.firstCall.args[1].triggerEvent).to.deep.equal({
        type: EVENTS.DEVICE.NEW_STATE,
        device_feature: 'garage-door-opening',
        previous_value: 1,
        last_value: 0,
        device: { name: 'Garage door', selector: 'garage-door' },
        deviceFeature: { name: 'Opening', selector: 'garage-door-opening' },
      });
      // the event every scene is checked against is left as it was emitted
      expect(newStateEvent).to.deep.equal({
        type: EVENTS.DEVICE.NEW_STATE,
        device_feature: 'garage-door-opening',
        previous_value: 1,
        last_value: 0,
      });
      assert.calledOnceWithExactly(message.sendToUser, 'pepper', 'Garage door (Opening): 1 -> 0', null, {
        service: undefined,
      });
    });

    it('should name the other device when the other feature of the trigger fires', async () => {
      await addSceneNamingItsTrigger();
      sceneManager.checkTrigger({
        type: EVENTS.DEVICE.NEW_STATE,
        device_feature: 'front-door-opening',
        previous_value: 1,
        last_value: 0,
      });
      await waitUntil(() => message.sendToUser.called, { message: 'the message to be sent' });
      expect(message.sendToUser.firstCall.args[1]).to.equal('Front door (Opening): 1 -> 0');
    });

    it('should name the device once a "for_duration" timer has finished', async () => {
      const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const execute = sinon.spy(sceneManager, 'execute');
        await sceneManager.addScene({
          selector: 'my-scene',
          active: true,
          actions: [[{ type: ACTIONS.LIGHT.TURN_ON, devices: ['light-1'] }]],
          triggers: [
            {
              type: EVENTS.DEVICE.NEW_STATE,
              device_feature: 'garage-door-opening',
              value: 0,
              operator: '=',
              for_duration: 10 * 60 * 1000,
            },
          ],
        });
        sceneManager.checkTrigger({
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'garage-door-opening',
          previous_value: 1,
          last_value: 0,
        });
        // the scene only starts once the door has stayed open for the whole duration: the
        // timer emits the event again, and the scene manager listens to it
        assert.notCalled(execute);
        clock.tick(10 * 60 * 1000);
        assert.calledOnce(execute);
        expect(execute.firstCall.args[1].triggerEvent).to.include({ previous_value: 0, last_value: 0 });
        expect(execute.firstCall.args[1].triggerEvent.device).to.deep.equal({
          name: 'Garage door',
          selector: 'garage-door',
        });
      } finally {
        clock.restore();
      }
    });

    it('should drop a "for_duration" timer whose feature no longer exists', async () => {
      const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const duration = 10 * 60 * 1000;
      const doorOpenedEvent = {
        type: EVENTS.DEVICE.NEW_STATE,
        device_feature: 'garage-door-opening',
        previous_value: 1,
        last_value: 0,
      };
      try {
        const execute = sinon.spy(sceneManager, 'execute');
        await sceneManager.addScene({
          selector: 'my-scene',
          active: true,
          actions: [[{ type: ACTIONS.LIGHT.TURN_ON, devices: ['light-1'] }]],
          triggers: [
            {
              type: EVENTS.DEVICE.NEW_STATE,
              device_feature: 'garage-door-opening',
              value: 0,
              operator: '=',
              for_duration: duration,
            },
          ],
        });
        sceneManager.checkTrigger(doorOpenedEvent);
        expect(sceneManager.checkTriggersDurationTimer.size).to.equal(1);

        // the device is deleted while the timer is pending, which removes the feature state
        sceneManager.stateManager.deleteState('deviceFeature', 'garage-door-opening');
        clock.tick(duration);
        assert.notCalled(execute);
        expect(sceneManager.checkTriggersDurationTimer.size).to.equal(0);

        // a feature re-created with the same selector (device paired again) must be
        // able to start a new timer, instead of hitting "already exist, not re-creating"
        sceneManager.stateManager.setState('deviceFeature', 'garage-door-opening', {
          name: 'Opening',
          selector: 'garage-door-opening',
          device_id: 'garage-door-id',
          last_value: 0,
        });
        sceneManager.checkTrigger(doorOpenedEvent);
        expect(sceneManager.checkTriggersDurationTimer.size).to.equal(1);
        clock.tick(duration);
        assert.calledOnce(execute);
      } finally {
        clock.restore();
      }
    });

    it('should run each scene once when two "for_duration" timers of the same feature finish', async () => {
      const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const minute = 60 * 1000;
      const addDoorOpenedScene = (selector, duration) =>
        sceneManager.addScene({
          selector,
          active: true,
          actions: [[{ type: ACTIONS.LIGHT.TURN_ON, devices: ['light-1'] }]],
          triggers: [
            {
              type: EVENTS.DEVICE.NEW_STATE,
              device_feature: 'garage-door-opening',
              value: 0,
              operator: '=',
              for_duration: duration,
            },
          ],
        });
      try {
        const execute = sinon.spy(sceneManager, 'execute');
        await addDoorOpenedScene('door-opened-1-minute', 1 * minute);
        await addDoorOpenedScene('door-opened-5-minutes', 5 * minute);
        sceneManager.checkTrigger({
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'garage-door-opening',
          previous_value: 1,
          last_value: 0,
        });
        // the door sends nothing more: each scene runs once, and no timer is started again
        clock.tick(60 * minute);
        expect(execute.args.map(([selector]) => selector)).to.deep.equal([
          'door-opened-1-minute',
          'door-opened-5-minutes',
        ]);
        expect(sceneManager.checkTriggersDurationTimer.size).to.equal(0);
      } finally {
        clock.restore();
      }
    });

    it('should cancel a "for_duration" timer when the timer of another scene finds its condition no longer valid', async () => {
      const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const minute = 60 * 1000;
      const addTemperatureScene = (selector, value, duration) =>
        sceneManager.addScene({
          selector,
          active: true,
          actions: [[{ type: ACTIONS.LIGHT.TURN_ON, devices: ['light-1'] }]],
          triggers: [
            {
              type: EVENTS.DEVICE.NEW_STATE,
              device_feature: 'temperature',
              operator: '>',
              value,
              for_duration: duration,
            },
          ],
        });
      const setTemperature = (value) =>
        sceneManager.stateManager.setState('deviceFeature', 'temperature', { last_value: value });
      const sendTemperature = (previousValue, lastValue) => {
        setTemperature(lastValue);
        sceneManager.checkTrigger({
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'temperature',
          previous_value: previousValue,
          last_value: lastValue,
        });
      };
      try {
        const execute = sinon.spy(sceneManager, 'execute');
        await addTemperatureScene('above-10', 10, 1 * minute);
        await addTemperatureScene('above-20', 20, 5 * minute);
        sendTemperature(5, 30);
        // a state sent with its date changes the value without checking the triggers
        setTemperature(15);
        clock.tick(2 * minute);
        expect(execute.args.map(([selector]) => selector)).to.deep.equal(['above-10']);
        execute.resetHistory();
        // above 20 again: the 5 minutes start again from here
        sendTemperature(15, 30);
        clock.tick(4 * minute);
        expect(execute.args.map(([selector]) => selector)).to.not.include('above-20');
        clock.tick(1 * minute);
        expect(execute.args.map(([selector]) => selector)).to.include('above-20');
      } finally {
        clock.restore();
      }
    });

    it('should not run the triggers without duration again when a "for_duration" timer finishes', async () => {
      const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const duration = 10 * 60 * 1000;
      const addTemperatureScene = (selector, triggers) =>
        sceneManager.addScene({
          selector,
          active: true,
          actions: [[{ type: ACTIONS.LIGHT.TURN_ON, devices: ['light-1'] }]],
          triggers: triggers.map((trigger) => ({
            type: EVENTS.DEVICE.NEW_STATE,
            device_feature: 'temperature',
            ...trigger,
          })),
        });
      const sendTemperature = (previousValue, lastValue) => {
        sceneManager.stateManager.setState('deviceFeature', 'temperature', { last_value: lastValue });
        sceneManager.checkTrigger({
          type: EVENTS.DEVICE.NEW_STATE,
          device_feature: 'temperature',
          previous_value: previousValue,
          last_value: lastValue,
        });
      };
      try {
        const execute = sinon.spy(sceneManager, 'execute');
        const isHot = { operator: '>', value: 25 };
        await addTemperatureScene('hot', [isHot]);
        await addTemperatureScene('any-change', [{ operator: 'changed' }]);
        await addTemperatureScene('hot-now-and-later', [isHot, { ...isHot, for_duration: duration }]);
        sendTemperature(20, 26);
        sendTemperature(26, 27);
        expect(execute.args.map(([selector]) => selector)).to.deep.equal([
          'hot',
          'any-change',
          'hot-now-and-later',
          'hot',
          'any-change',
          'hot-now-and-later',
        ]);
        execute.resetHistory();
        // only the trigger which was waiting runs its scene, once
        clock.tick(duration);
        expect(execute.args.map(([selector]) => selector)).to.deep.equal(['hot-now-and-later']);
      } finally {
        clock.restore();
      }
    });

    it('should leave the device empty when the state does not hold it', async () => {
      sceneManager.stateManager.deleteState('deviceById', 'garage-door-id');
      const execute = sinon.spy(sceneManager, 'execute');
      await addSceneNamingItsTrigger();
      sceneManager.checkTrigger({
        type: EVENTS.DEVICE.NEW_STATE,
        device_feature: 'garage-door-opening',
        previous_value: 1,
        last_value: 0,
      });
      await waitUntil(() => message.sendToUser.called, { message: 'the message to be sent' });
      expect(execute.firstCall.args[1].triggerEvent).to.deep.equal({
        type: EVENTS.DEVICE.NEW_STATE,
        device_feature: 'garage-door-opening',
        previous_value: 1,
        last_value: 0,
        device: { name: undefined, selector: undefined },
        deviceFeature: { name: 'Opening', selector: 'garage-door-opening' },
      });
      expect(message.sendToUser.firstCall.args[1]).to.equal(' (Opening): 1 -> 0');
    });

    it('should hand over the event as it is when the state does not hold the feature', async () => {
      sceneManager.stateManager.deleteState('deviceFeature', 'garage-door-opening');
      const execute = sinon.spy(sceneManager, 'execute');
      await addSceneNamingItsTrigger();
      const newStateEvent = {
        type: EVENTS.DEVICE.NEW_STATE,
        device_feature: 'garage-door-opening',
        previous_value: 1,
        last_value: 0,
      };
      sceneManager.checkTrigger(newStateEvent);
      await waitUntil(() => message.sendToUser.called, { message: 'the message to be sent' });
      expect(execute.firstCall.args[1].triggerEvent).to.equal(newStateEvent);
      expect(message.sendToUser.firstCall.args[1]).to.equal(' (): 1 -> 0');
    });
  });
});

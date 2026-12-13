const EventEmitter = require('events');
const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const db = require('../../../models');
const Device = require('../../../lib/device');
const Job = require('../../../lib/job');

const event = new EventEmitter();
const job = new Job(event);

const DOOR_FEATURE_ID = 'ca91dfdf-55b2-4cf8-a58b-99c0fbf6f5e4';
const WINDOW_FEATURE_ID = 'ce9dc798-b09f-4e51-8c16-311cdebf97cd';
const NEVER_REPORTED_FEATURE_ID = 'bb1af3b9-f87d-4d9c-b5be-958cd9d28900';

const ONE_MINUTE_IN_MS = 60 * 1000;
const ONE_DAY_IN_MS = 24 * 60 * ONE_MINUTE_IN_MS;

describe('Device.getLastStateChanges', function Describe() {
  this.timeout(15000);

  let deviceInstance;
  let now;
  let deviceFeaturesBySelector;

  const minutesAgo = (minutes) => new Date(now.getTime() - minutes * ONE_MINUTE_IN_MS);
  const daysAgo = (days) => new Date(now.getTime() - days * ONE_DAY_IN_MS);

  // The history duration chosen in the settings, last changed at the given date.
  const setHistoryDuration = (value, setAt) =>
    db.Variable.create(
      {
        name: 'DEVICE_STATE_HISTORY_IN_DAYS',
        value,
        service_id: null,
        user_id: null,
        created_at: setAt,
        updated_at: setAt,
      },
      { silent: true },
    );

  beforeEach(async () => {
    now = new Date();
    await db.duckDbWriteConnectionAllAsync('DELETE FROM t_device_feature_state');
    deviceFeaturesBySelector = {
      door: {
        id: DOOR_FEATURE_ID,
        keep_history: true,
        last_value_changed: minutesAgo(1),
      },
      window: {
        id: WINDOW_FEATURE_ID,
        keep_history: true,
        last_value_changed: daysAgo(2),
      },
      'no-history': {
        id: NEVER_REPORTED_FEATURE_ID,
        keep_history: false,
        last_value_changed: minutesAgo(1),
      },
    };
    const stateManager = {
      get: (entity, selector) => deviceFeaturesBySelector[selector] || null,
    };
    // No purge of the states by default: DEVICE_STATE_HISTORY_IN_DAYS is not set
    deviceInstance = new Device(event, {}, stateManager, {}, {}, {}, job);
  });

  afterEach(() => {
    // restore, not reset: one test spies on the DuckDB read connection, which must not stay
    // wrapped for the next ones.
    sinon.restore();
  });

  it('should return an empty object when no selector is given', async () => {
    const lastStateChanges = await deviceInstance.getLastStateChanges([]);
    expect(lastStateChanges).to.deep.equal({});
  });

  it('should ignore unknown features and features without history', async () => {
    const lastStateChanges = await deviceInstance.getLastStateChanges(['unknown-feature', 'no-history']);
    expect(lastStateChanges).to.deep.equal({});
  });

  it('should return the date of the last value change, not the date of the last state report', async () => {
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [
      { value: 0, created_at: minutesAgo(50) },
      // The sensor re-published the same value: this is not a state change
      { value: 0, created_at: minutesAgo(40) },
      { value: 1, created_at: minutesAgo(30) },
      { value: 1, created_at: minutesAgo(20) },
    ]);
    const lastStateChanges = await deviceInstance.getLastStateChanges(['door']);
    expect(lastStateChanges).to.deep.equal({ door: minutesAgo(30) });
  });

  it('should return the last change of each requested feature', async () => {
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [
      { value: 0, created_at: minutesAgo(50) },
      { value: 1, created_at: minutesAgo(30) },
    ]);
    await db.duckDbBatchInsertState(WINDOW_FEATURE_ID, [
      { value: 1, created_at: minutesAgo(45) },
      { value: 0, created_at: minutesAgo(10) },
    ]);
    const lastStateChanges = await deviceInstance.getLastStateChanges(['door', 'window']);
    expect(lastStateChanges).to.deep.equal({
      door: minutesAgo(30),
      window: minutesAgo(10),
    });
  });

  it('should widen the search window until the change is found', async () => {
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [
      { value: 0, created_at: daysAgo(60) },
      { value: 1, created_at: daysAgo(40) },
      { value: 1, created_at: minutesAgo(5) },
    ]);
    const lastStateChanges = await deviceInstance.getLastStateChanges(['door']);
    expect(lastStateChanges).to.deep.equal({ door: daysAgo(40) });
  });

  it('should find a change older than the widest bounded window', async () => {
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [
      { value: 0, created_at: daysAgo(500) },
      { value: 1, created_at: daysAgo(400) },
    ]);
    const lastStateChanges = await deviceInstance.getLastStateChanges(['door']);
    expect(lastStateChanges).to.deep.equal({ door: daysAgo(400) });
  });

  it('should return the date of the first state when the value never changed', async () => {
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [
      { value: 1, created_at: minutesAgo(50) },
      { value: 1, created_at: minutesAgo(10) },
    ]);
    const lastStateChanges = await deviceInstance.getLastStateChanges(['door']);
    expect(lastStateChanges).to.deep.equal({ door: minutesAgo(50) });
  });

  // A door sensor just created (in the MQTT integration, for instance) while the door is closed:
  // its only state has no previous one to differ from.
  it('should return the date of the only state of a sensor just added', async () => {
    await setHistoryDuration('90', daysAgo(300));
    deviceFeaturesBySelector.door.created_at = minutesAgo(6);
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [{ value: 0, created_at: minutesAgo(5) }]);
    await db.duckDbBatchInsertState(WINDOW_FEATURE_ID, [
      { value: 0, created_at: minutesAgo(50) },
      { value: 1, created_at: minutesAgo(30) },
    ]);
    const lastStateChanges = await deviceInstance.getLastStateChanges(['door', 'window']);
    expect(lastStateChanges).to.deep.equal({ door: minutesAgo(5), window: minutesAgo(30) });
  });

  it('should return null when the value never changed since the oldest state kept by the purge', async () => {
    // 90 days of history are kept, and the door sensor is older than that: it may have been
    // closed long before its oldest state still in the history.
    await setHistoryDuration('90', daysAgo(300));
    deviceFeaturesBySelector.door.created_at = daysAgo(200);
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [
      { value: 0, created_at: daysAgo(89) },
      { value: 0, created_at: minutesAgo(10) },
    ]);
    const lastStateChanges = await deviceInstance.getLastStateChanges(['door']);
    expect(lastStateChanges).to.deep.equal({ door: null });
  });

  it('should return null when the value never changed and the creation date of the feature is unknown', async () => {
    await setHistoryDuration('90', daysAgo(300));
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [{ value: 0, created_at: minutesAgo(10) }]);
    const lastStateChanges = await deviceInstance.getLastStateChanges(['door']);
    expect(lastStateChanges).to.deep.equal({ door: null });
  });

  it('should return the date of the first state when every state is kept', async () => {
    await setHistoryDuration('-1', daysAgo(900));
    deviceFeaturesBySelector.door.created_at = daysAgo(800);
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [
      { value: 0, created_at: daysAgo(700) },
      { value: 0, created_at: minutesAgo(10) },
    ]);
    const lastStateChanges = await deviceInstance.getLastStateChanges(['door']);
    expect(lastStateChanges).to.deep.equal({ door: daysAgo(700) });
  });

  // 30 days of history were kept, then every state from 10 days ago on: the states purged before
  // are not back, and the oldest state left says nothing of when the door was closed.
  it('should return null when states were purged before every state was kept', async () => {
    await setHistoryDuration('-1', daysAgo(10));
    deviceFeaturesBySelector.door.created_at = daysAgo(200);
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [
      { value: 0, created_at: daysAgo(40) },
      { value: 0, created_at: minutesAgo(10) },
    ]);
    const lastStateChanges = await deviceInstance.getLastStateChanges(['door']);
    expect(lastStateChanges).to.deep.equal({ door: null });
  });

  it('should return null when a longer history was chosen after the sensor was created', async () => {
    await setHistoryDuration('365', daysAgo(10));
    deviceFeaturesBySelector.door.created_at = daysAgo(100);
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [
      { value: 0, created_at: daysAgo(40) },
      { value: 0, created_at: minutesAgo(10) },
    ]);
    const lastStateChanges = await deviceInstance.getLastStateChanges(['door']);
    expect(lastStateChanges).to.deep.equal({ door: null });
  });

  it('should return the date of the first state of a sensor created after the history duration was set', async () => {
    await setHistoryDuration('-1', daysAgo(10));
    deviceFeaturesBySelector.door.created_at = daysAgo(5);
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [
      { value: 0, created_at: daysAgo(5) },
      { value: 0, created_at: minutesAgo(10) },
    ]);
    const lastStateChanges = await deviceInstance.getLastStateChanges(['door']);
    expect(lastStateChanges).to.deep.equal({ door: daysAgo(5) });
  });

  // Not an integer: device.purgeStates purges nothing since it was set.
  it('should read a history duration which is not an integer as no purge since it was set', async () => {
    await setHistoryDuration('not-a-number', daysAgo(10));
    deviceFeaturesBySelector.door.created_at = daysAgo(5);
    deviceFeaturesBySelector.window.created_at = daysAgo(20);
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [{ value: 0, created_at: daysAgo(5) }]);
    await db.duckDbBatchInsertState(WINDOW_FEATURE_ID, [{ value: 1, created_at: daysAgo(4) }]);
    const lastStateChanges = await deviceInstance.getLastStateChanges(['door', 'window']);
    expect(lastStateChanges).to.deep.equal({ door: daysAgo(5), window: null });
  });

  it('should not read the history duration when every feature changed at least once', async () => {
    const findVariableSpy = sinon.spy(db.Variable, 'findOne');
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [
      { value: 0, created_at: daysAgo(60) },
      { value: 1, created_at: daysAgo(40) },
    ]);
    await deviceInstance.getLastStateChanges(['door']);
    expect(findVariableSpy.called).to.equal(false);
  });

  it('should not run the unbounded window function when the value never changed', async () => {
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [
      { value: 1, created_at: daysAgo(500) },
      { value: 1, created_at: daysAgo(400) },
    ]);
    const readSpy = sinon.spy(db, 'duckDbReadConnectionAllAsync');

    const lastStateChanges = await deviceInstance.getLastStateChanges(['door']);

    expect(lastStateChanges).to.deep.equal({ door: daysAgo(500) });
    const windowQueries = readSpy
      .getCalls()
      .map((call) => call.args[0])
      .filter((query) => query.includes('LAG('));
    const unboundedWindowQueries = windowQueries.filter((query) => !query.includes('created_at >='));
    expect(unboundedWindowQueries).to.deep.equal([]);
    // The feature is dropped right after the narrowest window came back empty, so the wider
    // bounded windows never run their window function over it either.
    expect(windowQueries).to.have.lengthOf(1);
  });

  it('should return null when the feature has no state at all', async () => {
    const lastStateChanges = await deviceInstance.getLastStateChanges(['door']);
    expect(lastStateChanges).to.deep.equal({ door: null });
  });

  it('should anchor the search on now when no feature ever reported a value', async () => {
    deviceFeaturesBySelector.door.last_value_changed = null;
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [
      { value: 0, created_at: minutesAgo(50) },
      { value: 1, created_at: minutesAgo(20) },
    ]);
    const lastStateChanges = await deviceInstance.getLastStateChanges(['door']);
    expect(lastStateChanges).to.deep.equal({ door: minutesAgo(20) });
  });

  it('should anchor the search on now when the most recent activity is in the future', async () => {
    deviceFeaturesBySelector.door.last_value_changed = new Date(now.getTime() + ONE_DAY_IN_MS);
    await db.duckDbBatchInsertState(DOOR_FEATURE_ID, [
      { value: 0, created_at: minutesAgo(50) },
      { value: 1, created_at: minutesAgo(20) },
    ]);
    const lastStateChanges = await deviceInstance.getLastStateChanges(['door']);
    expect(lastStateChanges).to.deep.equal({ door: minutesAgo(20) });
  });
});

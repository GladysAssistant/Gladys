const EventEmitter = require('events');
const { assert, expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { fake, assert: sinonAssert } = sinon;
const uuid = require('uuid');
const Device = require('../../../lib/device');
const StateManager = require('../../../lib/state');
const ServiceManager = require('../../../lib/service');
const Job = require('../../../lib/job');
const db = require('../../../models');

const event = new EventEmitter();
const job = new Job(event);

const SEEDED_SERVICE_ID = 'a810b8db-6d04-4697-bed3-c4b72c996279';
const SEEDED_ROOM_ID = '2398c689-8b47-43cc-ad32-e98d9be098b5';
const SEEDED_USER_ID = '0cd30aef-9c4e-4a23-88e3-3547971296e5';

const buildFeature = (deviceId, name, category, type, extra = {}) => ({
  id: uuid.v4(),
  name,
  selector: name,
  external_id: name,
  category,
  type,
  read_only: false,
  has_feedback: false,
  keep_history: true,
  min: 0,
  max: 100,
  device_id: deviceId,
  ...extra,
});

const countDuckDbStates = async (featureId) => {
  const [{ count }] = await db.duckDbReadConnectionAllAsync(
    'SELECT COUNT(*) AS count FROM t_device_feature_state WHERE device_feature_id = CAST(? AS UUID)',
    featureId,
  );
  return Number(count);
};

describe('Device.migrate', function Describe() {
  // Every DuckDB-backed suite in this folder raises the mocha timeout: the slicing
  // tests below drive dozens of write statements and do not fit in the 2s default.
  this.timeout(15000);
  let deviceManager;
  let sceneManagerFake;
  let destinationService;
  let sourceDevice;
  let destinationDevice;
  let sourceTempFeature;
  let sourceBinaryFeature;
  let destinationTempFeature;

  beforeEach(async () => {
    await db.duckDbWriteConnectionAllAsync('DELETE FROM t_device_feature_state');
    const stateManager = new StateManager(event);
    const serviceManager = new ServiceManager({}, stateManager);
    deviceManager = new Device(event, {}, stateManager, serviceManager, {}, {}, job);
    sceneManagerFake = { update: fake.resolves(null) };
    deviceManager.sceneManager = sceneManagerFake;

    destinationService = await db.Service.create({
      name: 'migration-destination-service',
      selector: `migration-destination-service-${uuid.v4()}`,
      version: '0.1.0',
    });
    sourceDevice = await db.Device.create({
      name: 'Migration source',
      selector: 'migration-source',
      external_id: 'migration-source',
      service_id: SEEDED_SERVICE_ID,
      room_id: SEEDED_ROOM_ID,
    });
    destinationDevice = await db.Device.create({
      name: 'Migration destination',
      selector: 'migration-destination',
      external_id: 'migration-destination',
      service_id: destinationService.id,
      room_id: null,
    });
    sourceTempFeature = await db.DeviceFeature.create(
      buildFeature(sourceDevice.id, 'migration-source-temp', 'temperature-sensor', 'decimal', {
        last_value: 21,
        last_value_changed: new Date('2024-06-01T00:00:00.000Z'),
      }),
    );
    sourceBinaryFeature = await db.DeviceFeature.create(
      buildFeature(sourceDevice.id, 'migration-source-binary', 'light', 'binary', {
        energy_parent_id: sourceTempFeature.id,
      }),
    );
    destinationTempFeature = await db.DeviceFeature.create(
      buildFeature(destinationDevice.id, 'migration-destination-temp', 'temperature-sensor', 'decimal'),
    );
    await db.DeviceFeature.create(
      buildFeature(destinationDevice.id, 'migration-destination-binary', 'light', 'binary'),
    );
  });

  afterEach(async () => {
    await db.EnergyPrice.destroy({ where: { selector: 'migration-energy-price' } });
    await db.EnergyContract.destroy({ where: { selector: 'migration-energy-contract' } });
    await db.Scene.destroy({ where: { selector: ['migration-scene', 'migration-scene-untouched'] } });
    await db.Dashboard.destroy({ where: { selector: 'migration-dashboard' } });
    await db.Device.destroy({
      where: { selector: ['migration-source', 'migration-destination', 'migration-child', 'migration-thermostat'] },
    });
    await db.Service.destroy({ where: { id: destinationService.id } });
    await db.duckDbWriteConnectionAllAsync('DELETE FROM t_device_feature_state');
  });

  it('should move history, rewrite scenes/dashboards, inherit room and destroy the source', async () => {
    await db.duckDbBatchInsertState(sourceTempFeature.id, [
      { value: 20, created_at: new Date('2024-01-01T00:00:00.000Z') },
      { value: 21, created_at: new Date('2024-01-02T00:00:00.000Z') },
      { value: 22, created_at: new Date('2024-01-03T00:00:00.000Z') },
    ]);
    // Unmapped source feature: its history is deleted, not moved
    await db.duckDbBatchInsertState(sourceBinaryFeature.id, [
      { value: 1, created_at: new Date('2024-01-01T00:00:00.000Z') },
    ]);
    // SQLite leftovers of a pre-DuckDB-migration install
    await db.DeviceFeatureState.create({ value: 20, device_feature_id: sourceTempFeature.id });
    await db.DeviceFeatureStateAggregate.create({ value: 20, type: 'daily', device_feature_id: sourceTempFeature.id });
    // Energy child on another device, pointing at the mapped source feature
    const childDevice = await db.Device.create({
      name: 'Migration child',
      selector: 'migration-child',
      external_id: 'migration-child',
      service_id: SEEDED_SERVICE_ID,
    });
    const childFeature = await db.DeviceFeature.create(
      buildFeature(childDevice.id, 'migration-child-power', 'switch', 'energy', {
        energy_parent_id: sourceTempFeature.id,
      }),
    );
    // Energy price contract using the source device as electric meter
    const energyPrice = await db.EnergyPrice.create({
      name: 'Migration energy price',
      selector: 'migration-energy-price',
      start_date: '2024-01-01',
      contract: 'base',
      price_type: 'consumption',
      price: 2000,
      currency: 'EUR',
      electric_meter_device_id: sourceDevice.id,
    });
    // Energy contract using the source device as electric meter
    const energyContract = await db.EnergyContract.create({
      name: 'Migration energy contract',
      selector: 'migration-energy-contract',
      valid_from: '2024-01-01',
      currency: 'EUR',
      timezone: 'Europe/Paris',
      tariff: {
        tariff_version: 1,
        components: [{ key: 'e', kind: 'consumption', rules: [], fallback: { price: 0.2 } }],
      },
      electric_meter_device_id: sourceDevice.id,
    });
    const scene = await db.Scene.create({
      name: 'Migration scene',
      selector: 'migration-scene',
      icon: 'fe fe-bell',
      actions: [
        [{ type: 'device.set-value', device_feature: 'migration-source-temp', value: 20 }],
        [
          {
            type: 'condition.if-then-else',
            if: [
              { type: 'device.get-value', device_feature: 'migration-source-temp' },
              // a condition of the block comparing the current state of a feature
              {
                type: 'condition.only-continue-if',
                conditions: [{ device_feature: 'migration-source-temp', operator: '<', value: 30 }],
              },
            ],
            then: [[{ type: 'light.turn-on', devices: ['migration-source'] }]],
            else: [[{ type: 'message.send-camera', camera: 'migration-source', user: 'john' }]],
          },
        ],
        // a condition names a feature when it compares its current state, a variable otherwise
        [
          {
            type: 'condition.only-continue-if',
            conditions: [
              { device_feature: 'migration-source-temp', operator: '>', value: 20 },
              { variable: '0.0.last_value', operator: '<', value: 30 },
            ],
          },
        ],
        // the energy price condition names its meter; a former save names a contract instead,
        // which the migration re-points itself
        [
          { type: 'energy-contract.current-price', electric_meter: 'migration-source', operator: '<', value: 0.2 },
          {
            type: 'energy-contract.current-price',
            energy_contract: 'migration-energy-contract',
            operator: '<',
            value: 0.2,
          },
        ],
      ],
      triggers: [
        { type: 'device.new-state', device_feature: 'migration-source-temp', operator: '=', value: 20 },
        {
          type: 'device.new-state',
          device_features: ['migration-source-temp', 'some-other-feature'],
          operator: '=',
          value: 20,
        },
        { type: 'energy-contract.price-changed', electric_meter: 'migration-source' },
        { type: 'energy-contract.price-changed', energy_contract: 'migration-energy-contract' },
      ],
    });
    await db.Scene.create({
      name: 'Migration scene untouched',
      selector: 'migration-scene-untouched',
      icon: 'fe fe-bell',
      actions: [
        [{ type: 'light.turn-on', devices: ['some-other-device'] }],
        // selectors named like members of Object are selectors like any other: not mapped,
        // so left as they are
        [
          { type: 'light.turn-on', devices: ['toString'] },
          {
            type: 'condition.only-continue-if',
            conditions: [{ device_feature: 'constructor', operator: '=', value: 1 }],
          },
        ],
      ],
      triggers: null,
    });
    const dashboard = await db.Dashboard.create({
      name: 'Migration dashboard',
      selector: 'migration-dashboard',
      user_id: SEEDED_USER_ID,
      type: 'main',
      visibility: 'private',
      // legacy column shape on purpose: creation normalizes it to sections,
      // and the migration must rewrite inside the section shape
      boxes: [
        [
          {
            type: 'chart',
            device_features: ['migration-source-temp', 'some-other-feature'],
            device_feature_names: ['My temp', 'Other'],
            title: 'Temp',
          },
          { type: 'devices', device_features: ['migration-source-binary'] },
          {
            type: 'chips',
            chips: [{ chip_type: 'device-feature', device_feature: 'migration-source-temp' }],
          },
          {
            type: 'house-view',
            image: 'gallery:house-solar',
            pins: [{ x_pct: 10, y_pct: 20, device_feature: 'migration-source-temp' }],
          },
          {
            type: 'scene',
            scenes: ['some-scene'],
            scene_status_features: { 'some-scene': 'migration-source-temp' },
          },
          {
            type: 'actions',
            actions: [{ action_type: 'device-feature', device_feature: 'migration-source-temp', value: 1 }],
          },
          { type: 'thermostat', thermostat_feature: 'migration-source-temp' },
          // the energy-price box names its meter; a former save names a contract instead
          { type: 'energy-price', electric_meter: 'migration-source' },
          { type: 'energy-price', energy_contract: 'migration-energy-contract' },
        ],
      ],
    });

    const result = await deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
      features_mapping: { 'migration-source-temp': 'migration-destination-temp' },
    });

    expect(result).to.deep.equal({
      success: true,
      duck_db_states_migrated: 3,
      scenes_updated: ['migration-scene'],
      dashboards_updated: ['migration-dashboard'],
    });
    // History moved to the destination feature, none left on the source
    expect(await countDuckDbStates(destinationTempFeature.id)).to.equal(3);
    expect(await countDuckDbStates(sourceTempFeature.id)).to.equal(0);
    expect(await countDuckDbStates(sourceBinaryFeature.id)).to.equal(0);
    // SQLite leftovers deleted
    expect(await db.DeviceFeatureState.count({ where: { device_feature_id: sourceTempFeature.id } })).to.equal(0);
    expect(await db.DeviceFeatureStateAggregate.count({ where: { device_feature_id: sourceTempFeature.id } })).to.equal(
      0,
    );
    // Source device destroyed
    expect(await db.Device.findOne({ where: { selector: 'migration-source' } })).to.equal(null);
    // Destination inherited the source's room
    const refreshedDestination = await db.Device.findOne({ where: { id: destinationDevice.id } });
    expect(refreshedDestination.room_id).to.equal(SEEDED_ROOM_ID);
    expect(deviceManager.stateManager.get('device', 'migration-destination').room_id).to.equal(SEEDED_ROOM_ID);
    // Last value copied (destination had none)
    const refreshedFeature = await db.DeviceFeature.findOne({ where: { id: destinationTempFeature.id } });
    expect(refreshedFeature.last_value).to.equal(21);
    expect(new Date(refreshedFeature.last_value_changed).toISOString()).to.equal('2024-06-01T00:00:00.000Z');
    // Energy child re-pointed to the destination feature
    const refreshedChild = await db.DeviceFeature.findOne({ where: { id: childFeature.id } });
    expect(refreshedChild.energy_parent_id).to.equal(destinationTempFeature.id);
    // Energy price contract re-pointed to the destination device
    const refreshedEnergyPrice = await db.EnergyPrice.findOne({ where: { id: energyPrice.id } });
    expect(refreshedEnergyPrice.electric_meter_device_id).to.equal(destinationDevice.id);
    // Energy contract re-pointed to the destination device (its FK cascades on delete)
    const refreshedEnergyContract = await db.EnergyContract.findOne({ where: { id: energyContract.id } });
    expect(refreshedEnergyContract.electric_meter_device_id).to.equal(destinationDevice.id);
    // Scene rewritten through the scene manager (RAM resync path)
    sinonAssert.calledOnceWithExactly(sceneManagerFake.update, 'migration-scene', {
      actions: [
        [{ type: 'device.set-value', device_feature: 'migration-destination-temp', value: 20 }],
        [
          {
            type: 'condition.if-then-else',
            if: [
              { type: 'device.get-value', device_feature: 'migration-destination-temp' },
              // a condition of the block comparing the current state of a feature
              {
                type: 'condition.only-continue-if',
                conditions: [{ device_feature: 'migration-destination-temp', operator: '<', value: 30 }],
              },
            ],
            then: [[{ type: 'light.turn-on', devices: ['migration-destination'] }]],
            else: [[{ type: 'message.send-camera', camera: 'migration-destination', user: 'john' }]],
          },
        ],
        [
          {
            type: 'condition.only-continue-if',
            conditions: [
              { device_feature: 'migration-destination-temp', operator: '>', value: 20 },
              { variable: '0.0.last_value', operator: '<', value: 30 },
            ],
          },
        ],
        [
          {
            type: 'energy-contract.current-price',
            electric_meter: 'migration-destination',
            operator: '<',
            value: 0.2,
          },
          {
            type: 'energy-contract.current-price',
            energy_contract: 'migration-energy-contract',
            operator: '<',
            value: 0.2,
          },
        ],
      ],
      triggers: [
        { type: 'device.new-state', device_feature: 'migration-destination-temp', operator: '=', value: 20 },
        {
          type: 'device.new-state',
          device_features: ['migration-destination-temp', 'some-other-feature'],
          operator: '=',
          value: 20,
        },
        { type: 'energy-contract.price-changed', electric_meter: 'migration-destination' },
        { type: 'energy-contract.price-changed', energy_contract: 'migration-energy-contract' },
      ],
    });
    // Dashboard rewritten in DB inside the normalized section shape,
    // positional companion arrays untouched
    const refreshedDashboard = await db.Dashboard.findOne({ where: { id: dashboard.id } });
    expect(refreshedDashboard.boxes).to.deep.equal([
      {
        columns: [
          [
            {
              type: 'chart',
              device_features: ['migration-destination-temp', 'some-other-feature'],
              device_feature_names: ['My temp', 'Other'],
              title: 'Temp',
            },
            { type: 'devices', device_features: ['migration-source-binary'] },
            {
              type: 'chips',
              chips: [{ chip_type: 'device-feature', device_feature: 'migration-destination-temp' }],
            },
            {
              type: 'house-view',
              image: 'gallery:house-solar',
              pins: [{ x_pct: 10, y_pct: 20, device_feature: 'migration-destination-temp' }],
            },
            {
              type: 'scene',
              scenes: ['some-scene'],
              scene_status_features: { 'some-scene': 'migration-destination-temp' },
            },
            {
              type: 'actions',
              actions: [{ action_type: 'device-feature', device_feature: 'migration-destination-temp', value: 1 }],
            },
            // thermostat_feature is a device-referencing box field: it must follow
            // the migrated feature, otherwise the widget and the regulation loop
            // keep pointing at a selector that no longer exists.
            { type: 'thermostat', thermostat_feature: 'migration-destination-temp' },
            // electric_meter is a device-referencing box field (device-migration.md B.3)
            { type: 'energy-price', electric_meter: 'migration-destination' },
            { type: 'energy-price', energy_contract: 'migration-energy-contract' },
          ],
        ],
      },
    ]);
    // Scene in DB untouched by the migration itself (the fake scene manager owns persistence)
    const untouchedScene = await db.Scene.findOne({ where: { id: scene.id } });
    expect(untouchedScene.selector).to.equal('migration-scene');
  });

  it('should only move states older than the destination oldest state', async () => {
    await db.Device.update({ room_id: SEEDED_ROOM_ID }, { where: { id: destinationDevice.id } });
    await db.DeviceFeature.update(
      { last_value: 25, last_value_changed: new Date('2025-01-01T00:00:00.000Z') },
      { where: { id: destinationTempFeature.id } },
    );
    // The source binary feature has no last_value_changed: nothing must be copied
    await db.DeviceFeature.update({ last_value: 1 }, { where: { selector: 'migration-destination-binary' } });
    await db.duckDbBatchInsertState(sourceTempFeature.id, [
      { value: 20, created_at: new Date('2024-01-01T00:00:00.000Z') },
      { value: 21, created_at: new Date('2024-03-01T00:00:00.000Z') },
      { value: 22, created_at: new Date('2024-05-01T00:00:00.000Z') },
    ]);
    await db.duckDbBatchInsertState(destinationTempFeature.id, [
      { value: 30, created_at: new Date('2024-02-01T00:00:00.000Z') },
      { value: 31, created_at: new Date('2024-04-01T00:00:00.000Z') },
    ]);

    const result = await deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
      features_mapping: {
        'migration-source-temp': 'migration-destination-temp',
        'migration-source-binary': 'migration-destination-binary',
      },
    });

    // Only the state older than 2024-02-01 moved; overlap states deleted
    expect(result.duck_db_states_migrated).to.equal(1);
    expect(await countDuckDbStates(destinationTempFeature.id)).to.equal(3);
    expect(await countDuckDbStates(sourceTempFeature.id)).to.equal(0);
    // Destination is fresher: last value not overwritten
    const refreshedFeature = await db.DeviceFeature.findOne({ where: { id: destinationTempFeature.id } });
    expect(refreshedFeature.last_value).to.equal(25);
    // Source binary has no last_value_changed: destination binary untouched
    const refreshedBinary = await db.DeviceFeature.findOne({ where: { selector: 'migration-destination-binary' } });
    expect(refreshedBinary.last_value).to.equal(1);
    // Destination already had a room: kept
    const refreshedDestination = await db.Device.findOne({ where: { id: destinationDevice.id } });
    expect(refreshedDestination.room_id).to.equal(SEEDED_ROOM_ID);
    sinonAssert.notCalled(sceneManagerFake.update);
  });

  it('should move the whole history in slices, with one cutoff per feature', async () => {
    // One state per month on the source features
    const sourceTempStates = [...Array(12)].map((value, month) => ({
      value: 20 + month,
      created_at: new Date(Date.UTC(2024, month, 1)),
    }));
    const sourceBinaryStates = [...Array(12)].map((value, month) => ({
      value: month % 2,
      created_at: new Date(Date.UTC(2024, month, 15)),
    }));
    await db.duckDbBatchInsertState(sourceTempFeature.id, sourceTempStates);
    await db.duckDbBatchInsertState(sourceBinaryFeature.id, sourceBinaryStates);
    // The two destination features have their own cutoff: the temperature one already has
    // history since July, the binary one has none and takes everything.
    await db.duckDbBatchInsertState(destinationTempFeature.id, [
      { value: 30, created_at: new Date(Date.UTC(2024, 6, 1)) },
    ]);
    const destinationBinaryFeature = await db.DeviceFeature.findOne({
      where: { selector: 'migration-destination-binary' },
    });
    // Small enough to force one slice per state: the slice bounds, the first slice
    // (no lower bound) and the last one (no upper bound) are all exercised.
    deviceManager.DUCKDB_STATES_MIGRATE_STATES_PER_SLICE = 1;
    deviceManager.DUCKDB_STATES_MIGRATE_MIN_PAUSE_IN_MS = 0;
    deviceManager.DUCKDB_STATES_MIGRATE_PAUSE_FACTOR = 0;

    const result = await deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
      features_mapping: {
        'migration-source-temp': 'migration-destination-temp',
        'migration-source-binary': 'migration-destination-binary',
      },
    });

    // 6 temperature states before July + the 12 binary states
    expect(result.duck_db_states_migrated).to.equal(18);
    expect(await countDuckDbStates(destinationTempFeature.id)).to.equal(7);
    expect(await countDuckDbStates(destinationBinaryFeature.id)).to.equal(12);
    expect(await countDuckDbStates(sourceTempFeature.id)).to.equal(0);
    expect(await countDuckDbStates(sourceBinaryFeature.id)).to.equal(0);
    // The moved values are the right ones, in the right order
    const movedStates = await db.duckDbReadConnectionAllAsync(
      'SELECT value FROM t_device_feature_state WHERE device_feature_id = CAST(? AS UUID) ORDER BY created_at',
      destinationTempFeature.id,
    );
    expect(movedStates.map((state) => state.value)).to.deep.equal([20, 21, 22, 23, 24, 25, 30]);
    // The job reports how many states were moved, live
    const migrationJob = await db.Job.findOne({ where: { type: 'device-migrate' }, order: [['created_at', 'DESC']] });
    expect(migrationJob.data.states_migrated).to.equal(18);
  });

  it('should cap each statement when every state shares the same timestamp', async () => {
    // Degenerate history: no time spread at all, so the time slices cannot split anything
    // and everything falls into the last (unbounded) slice. The cardinality cap is then
    // the only thing keeping a statement small.
    const sameDate = new Date('2024-01-01T00:00:00.000Z');
    await db.duckDbBatchInsertState(
      sourceTempFeature.id,
      [...Array(20)].map(() => ({ value: 20, created_at: sameDate })),
    );
    // Unmapped feature on the same timestamp: its history is deleted, not moved, so the
    // capped DELETE has to repeat too, not only the capped UPDATE.
    await db.duckDbBatchInsertState(
      sourceBinaryFeature.id,
      [...Array(11)].map(() => ({ value: 1, created_at: sameDate })),
    );
    const CAP = 3;
    deviceManager.DUCKDB_STATES_MIGRATE_STATES_PER_SLICE = CAP;
    deviceManager.DUCKDB_STATES_MIGRATE_MIN_PAUSE_IN_MS = 0;
    deviceManager.DUCKDB_STATES_MIGRATE_PAUSE_FACTOR = 0;
    // Assert the property rather than the SQL text: no single write statement may report
    // more than CAP affected rows. Final counts alone would also pass uncapped.
    const realWrite = db.duckDbWriteConnectionAllAsync;
    const affectedRowCounts = [];
    db.duckDbWriteConnectionAllAsync = async (query, ...params) => {
      const result = await realWrite(query, ...params);
      if (result && result[0] && result[0].Count !== undefined) {
        affectedRowCounts.push({ query, count: Number(result[0].Count) });
      }
      return result;
    };

    let result;
    try {
      result = await deviceManager.migrate('migration-source', {
        destination_device_selector: 'migration-destination',
        features_mapping: { 'migration-source-temp': 'migration-destination-temp' },
      });
    } finally {
      db.duckDbWriteConnectionAllAsync = realWrite;
    }

    expect(result.duck_db_states_migrated).to.equal(20);
    expect(await countDuckDbStates(destinationTempFeature.id)).to.equal(20);
    expect(await countDuckDbStates(sourceTempFeature.id)).to.equal(0);
    expect(await countDuckDbStates(sourceBinaryFeature.id)).to.equal(0);
    // Both write paths had to repeat, and none of them ever exceeded the cap
    const updates = affectedRowCounts.filter((statement) => statement.query.includes('UPDATE'));
    const deletes = affectedRowCounts.filter((statement) => statement.query.includes('DELETE'));
    expect(updates.filter((statement) => statement.count === CAP).length).to.be.at.least(6);
    expect(deletes.filter((statement) => statement.count === CAP).length).to.be.at.least(3);
    expect(Math.max(...affectedRowCounts.map((statement) => statement.count))).to.equal(CAP);
  });

  it('should move a state published by the source device while the last slice was draining', async () => {
    await db.duckDbBatchInsertState(sourceTempFeature.id, [
      { value: 20, created_at: new Date('2024-01-01T00:00:00.000Z') },
      { value: 21, created_at: new Date('2024-06-01T00:00:00.000Z') },
      { value: 22, created_at: new Date('2024-12-01T00:00:00.000Z') },
    ]);
    deviceManager.DUCKDB_STATES_MIGRATE_STATES_PER_SLICE = 1;
    deviceManager.DUCKDB_STATES_MIGRATE_MIN_PAUSE_IN_MS = 0;
    deviceManager.DUCKDB_STATES_MIGRATE_PAUSE_FACTOR = 0;
    // The old integration is still polling: a state lands after the last slice was
    // drained. The destination feature has no history, so the mapping asks to keep it.
    const realUpdateProgress = deviceManager.job.updateProgress.bind(deviceManager.job);
    let lateStateWritten = false;
    deviceManager.job.updateProgress = async (...args) => {
      const returnedValue = await realUpdateProgress(...args);
      if (!lateStateWritten && args[1] === 40) {
        lateStateWritten = true;
        await db.duckDbBatchInsertState(sourceTempFeature.id, [
          { value: 99, created_at: new Date('2025-01-01T00:00:00.000Z') },
        ]);
      }
      return returnedValue;
    };

    let result;
    try {
      result = await deviceManager.migrate('migration-source', {
        destination_device_selector: 'migration-destination',
        features_mapping: { 'migration-source-temp': 'migration-destination-temp' },
      });
    } finally {
      deviceManager.job.updateProgress = realUpdateProgress;
    }

    expect(lateStateWritten).to.equal(true);
    // Moved, not deleted, and counted
    expect(result.duck_db_states_migrated).to.equal(4);
    expect(await countDuckDbStates(destinationTempFeature.id)).to.equal(4);
    expect(await countDuckDbStates(sourceTempFeature.id)).to.equal(0);
    const movedStates = await db.duckDbReadConnectionAllAsync(
      'SELECT value FROM t_device_feature_state WHERE device_feature_id = CAST(? AS UUID) ORDER BY created_at',
      destinationTempFeature.id,
    );
    expect(movedStates.map((state) => state.value)).to.deep.equal([20, 21, 22, 99]);
  });

  it('should sweep a state back-dated into an already processed slice', async () => {
    await db.duckDbBatchInsertState(sourceTempFeature.id, [
      { value: 20, created_at: new Date('2024-01-01T00:00:00.000Z') },
      { value: 21, created_at: new Date('2024-06-01T00:00:00.000Z') },
      { value: 22, created_at: new Date('2024-12-01T00:00:00.000Z') },
    ]);
    deviceManager.DUCKDB_STATES_MIGRATE_STATES_PER_SLICE = 1;
    deviceManager.DUCKDB_STATES_MIGRATE_MIN_PAUSE_IN_MS = 0;
    deviceManager.DUCKDB_STATES_MIGRATE_PAUSE_FACTOR = 0;
    // The point of the sweep: `destroy` refuses to delete a device that still has states,
    // and it counts them before the migration gets a chance to clean up. Zero tolerance
    // here, so a single state left behind fails the migration instead of passing silently.
    deviceManager.MAX_NUMBER_OF_STATES_ALLOWED_TO_DELETE_DEVICE = 0;
    // The source device is still alive while the migration runs: simulate a state written
    // with a past timestamp, right after the slice covering that timestamp was processed.
    const realUpdateProgress = deviceManager.job.updateProgress.bind(deviceManager.job);
    let backDatedStateWritten = false;
    deviceManager.job.updateProgress = async (...args) => {
      const returnedValue = await realUpdateProgress(...args);
      if (!backDatedStateWritten && args[1] > 5) {
        backDatedStateWritten = true;
        await db.duckDbBatchInsertState(sourceTempFeature.id, [
          { value: 99, created_at: new Date('2024-01-01T12:00:00.000Z') },
        ]);
      }
      return returnedValue;
    };

    try {
      await deviceManager.migrate('migration-source', {
        destination_device_selector: 'migration-destination',
        features_mapping: { 'migration-source-temp': 'migration-destination-temp' },
      });
    } finally {
      deviceManager.job.updateProgress = realUpdateProgress;
    }

    expect(backDatedStateWritten).to.equal(true);
    // The back-dated state is dropped, not moved, but nothing is left on the source: the
    // destroy at the end of the migration would refuse to run otherwise.
    expect(await countDuckDbStates(sourceTempFeature.id)).to.equal(0);
    expect(await countDuckDbStates(destinationTempFeature.id)).to.equal(3);
    expect(await db.Device.findOne({ where: { selector: 'migration-source' } })).to.equal(null);
  });

  it('should succeed and hand the source over to the background deletion when it saved too many states meanwhile', async () => {
    deviceManager.MAX_NUMBER_OF_STATES_ALLOWED_TO_DELETE_DEVICE = 0;
    deviceManager.destroyAfterStatesPurge = fake.resolves(null);
    // the source keeps publishing while scenes and dashboards are rewritten, after its
    // history was swept
    const realUpdateProgress = deviceManager.job.updateProgress.bind(deviceManager.job);
    deviceManager.job.updateProgress = async (...args) => {
      const returnedValue = await realUpdateProgress(...args);
      if (args[2] && args[2].step === 'deleting_source_device') {
        await db.duckDbBatchInsertState(sourceTempFeature.id, [{ value: 30, created_at: new Date() }]);
      }
      return returnedValue;
    };
    let result;
    try {
      result = await deviceManager.migrate('migration-source', {
        destination_device_selector: 'migration-destination',
        features_mapping: { 'migration-source-temp': 'migration-destination-temp' },
      });
    } finally {
      deviceManager.job.updateProgress = realUpdateProgress;
    }
    expect(result.success).to.equal(true);
    sinonAssert.calledOnce(deviceManager.destroyAfterStatesPurge);
    expect(deviceManager.destroyAfterStatesPurge.firstCall.args[0]).to.have.property('selector', 'migration-source');
    expect(deviceManager.migrationsInProgress.size).to.equal(0);
  });

  it('should fail when deleting the source fails for another reason', async () => {
    const realDestroy = deviceManager.destroy;
    deviceManager.destroy = fake.rejects(new Error('database is locked'));
    try {
      const promise = deviceManager.migrate('migration-source', {
        destination_device_selector: 'migration-destination',
        features_mapping: { 'migration-source-temp': 'migration-destination-temp' },
      });
      await assert.isRejected(promise, 'database is locked');
    } finally {
      deviceManager.destroy = realDestroy;
    }
    expect(deviceManager.migrationsInProgress.size).to.equal(0);
  });

  it('should delete the whole history when nothing is mapped', async () => {
    // "Migrate without history": the user maps no feature at all, the source history is
    // dropped rather than moved, and no UPDATE is ever built.
    await db.duckDbBatchInsertState(sourceTempFeature.id, [
      { value: 20, created_at: new Date('2024-01-01T00:00:00.000Z') },
      { value: 21, created_at: new Date('2024-02-01T00:00:00.000Z') },
    ]);
    deviceManager.DUCKDB_STATES_MIGRATE_MIN_PAUSE_IN_MS = 0;

    const result = await deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
      features_mapping: {},
    });

    expect(result.duck_db_states_migrated).to.equal(0);
    expect(await countDuckDbStates(sourceTempFeature.id)).to.equal(0);
    expect(await countDuckDbStates(destinationTempFeature.id)).to.equal(0);
    expect(await db.Device.findOne({ where: { selector: 'migration-source' } })).to.equal(null);
  });

  it('should report a zero count when the mapped features have no history', async () => {
    const result = await deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
      features_mapping: { 'migration-source-temp': 'migration-destination-temp' },
    });

    expect(result.duck_db_states_migrated).to.equal(0);
    // The count is published up front, so the jobs page shows "0 states moved" rather
    // than nothing at all when the history move returns early.
    const migrationJob = await db.Job.findOne({ where: { type: 'device-migrate' }, order: [['created_at', 'DESC']] });
    expect(migrationJob.data.states_migrated).to.equal(0);
  });

  it('should re-point the thermostat params naming a migrated feature', async () => {
    // A thermostat regulating on the source sensor, and switching a feature the
    // mapping leaves out.
    const thermostat = await db.Device.create(
      {
        name: 'Migration thermostat',
        selector: 'migration-thermostat',
        external_id: 'thermostat:migration',
        service_id: SEEDED_SERVICE_ID,
        params: [
          { name: 'THERMOSTAT_TEMPERATURE_FEATURE', value: 'migration-source-temp' },
          { name: 'THERMOSTAT_SWITCH_FEATURE', value: 'migration-source-binary' },
          // Same value under a name that does not reference a feature: left alone.
          { name: 'THERMOSTAT_MODE', value: 'migration-source-temp' },
        ],
      },
      { include: [{ model: db.DeviceParam, as: 'params' }] },
    );
    const notify = sinon.spy(deviceManager, 'notify');

    await deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
      features_mapping: { 'migration-source-temp': 'migration-destination-temp' },
    });

    const params = await db.DeviceParam.findAll({ where: { device_id: thermostat.id }, raw: true });
    const valueOf = (name) => params.find((param) => param.name === name).value;
    expect(valueOf('THERMOSTAT_TEMPERATURE_FEATURE')).to.equal('migration-destination-temp');
    expect(valueOf('THERMOSTAT_SWITCH_FEATURE')).to.equal('migration-source-binary');
    expect(valueOf('THERMOSTAT_MODE')).to.equal('migration-source-temp');
    // Refreshed in the cache, and its service told, so it drops what it cached.
    const cached = deviceManager.stateManager.get('device', 'migration-thermostat');
    expect(cached.params.find((param) => param.name === 'THERMOSTAT_TEMPERATURE_FEATURE').value).to.equal(
      'migration-destination-temp',
    );
    sinonAssert.calledWith(notify, sinon.match({ selector: 'migration-thermostat' }), 'device.update');
    notify.restore();
  });

  it('should re-point the pilot wire a thermostat drives', async () => {
    const thermostat = await db.Device.create(
      {
        name: 'Migration pilot-wire thermostat',
        selector: 'migration-pilot-wire-thermostat',
        external_id: 'thermostat:migration-pilot-wire',
        service_id: SEEDED_SERVICE_ID,
        params: [{ name: 'THERMOSTAT_PILOT_WIRE_FEATURE', value: 'migration-source-binary' }],
      },
      { include: [{ model: db.DeviceParam, as: 'params' }] },
    );

    await deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
      features_mapping: { 'migration-source-binary': 'migration-destination-binary' },
    });

    const param = await db.DeviceParam.findOne({
      where: { device_id: thermostat.id, name: 'THERMOSTAT_PILOT_WIRE_FEATURE' },
    });
    expect(param.value).to.equal('migration-destination-binary');
  });

  // A thermostat may watch several windows and average several probes, stored as
  // a JSON array (thermostat.md A.1.1): only the migrated entry is replaced.
  it('should re-point the migrated entry of a thermostat sensor list in place', async () => {
    const thermostat = await db.Device.create(
      {
        name: 'Migration thermostat',
        selector: 'migration-thermostat',
        external_id: 'thermostat:migration',
        service_id: SEEDED_SERVICE_ID,
        params: [
          { name: 'THERMOSTAT_TEMPERATURE_FEATURE', value: '["other-probe","migration-source-temp"]' },
          // A list that names no migrated feature is left untouched.
          { name: 'THERMOSTAT_WINDOW_FEATURE', value: '["salon-window","kitchen-door"]' },
        ],
      },
      { include: [{ model: db.DeviceParam, as: 'params' }] },
    );

    await deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
      features_mapping: { 'migration-source-temp': 'migration-destination-temp' },
    });

    const params = await db.DeviceParam.findAll({ where: { device_id: thermostat.id }, raw: true });
    const valueOf = (name) => params.find((param) => param.name === name).value;
    expect(valueOf('THERMOSTAT_TEMPERATURE_FEATURE')).to.equal('["other-probe","migration-destination-temp"]');
    expect(valueOf('THERMOSTAT_WINDOW_FEATURE')).to.equal('["salon-window","kitchen-door"]');
  });

  it('should re-point the migrated features of the devices a thermostat drives', async () => {
    const createThermostat = (suffix, value) =>
      db.Device.create(
        {
          name: `Migration thermostat ${suffix}`,
          selector: `migration-thermostat-${suffix}`,
          external_id: `thermostat:migration-${suffix}`,
          service_id: SEEDED_SERVICE_ID,
          params: [
            { name: 'THERMOSTAT_SWITCH_FEATURE', value: '["other-switch","migration-source-binary"]' },
            { name: 'THERMOSTAT_OTHER_DEVICES', value },
          ],
        },
        { include: [{ model: db.DeviceParam, as: 'params' }] },
      );
    const first = await createThermostat('1', '[{"target":"radiator-2","power":"migration-source-binary"}]');
    const second = await createThermostat('2', '[{"target":"radiator-2"}]');

    await deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
      features_mapping: { 'migration-source-binary': 'migration-destination-binary' },
    });

    const read = async (device, name) =>
      (await db.DeviceParam.findOne({ where: { device_id: device.id, name }, raw: true })).value;
    expect(await read(first, 'THERMOSTAT_SWITCH_FEATURE')).to.equal('["other-switch","migration-destination-binary"]');
    expect(await read(first, 'THERMOSTAT_OTHER_DEVICES')).to.equal(
      '[{"target":"radiator-2","power":"migration-destination-binary"}]',
    );
    expect(await read(second, 'THERMOSTAT_OTHER_DEVICES')).to.equal('[{"target":"radiator-2"}]');
  });

  const migrateWith = async (params) => {
    const thermostat = await db.Device.create(
      {
        name: 'Migration thermostat',
        selector: 'migration-thermostat',
        external_id: 'thermostat:migration',
        service_id: SEEDED_SERVICE_ID,
        params: Object.entries(params).map(([name, value]) => ({ name, value })),
      },
      { include: [{ model: db.DeviceParam, as: 'params' }] },
    );
    await deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
      features_mapping: { 'migration-source-temp': 'migration-destination-temp' },
    });
    const rows = await db.DeviceParam.findAll({ where: { device_id: thermostat.id }, raw: true });
    return Object.fromEntries(rows.map(({ name, value }) => [name, value]));
  };

  it('should merge a device migrated onto the main one of the same thermostat, with no control on either', async () => {
    // Another device is migrated onto the main one, saved by the form with no control.
    const bare = {
      THERMOSTAT_TARGET_FEATURE: 'migration-destination-temp',
      THERMOSTAT_MODE_FEATURE: '',
      THERMOSTAT_POWER_FEATURE: '',
      THERMOSTAT_STATE_FEATURE: '',
    };
    expect(
      await migrateWith({ ...bare, THERMOSTAT_OTHER_DEVICES: '[{"target":"migration-source-temp"}]' }),
    ).to.deep.equal({ ...bare, THERMOSTAT_OTHER_DEVICES: '' });
  });

  it('should give the main device of a thermostat the controls of the one it is migrated onto', async () => {
    // The main device is migrated onto one of the others, whose power it takes.
    expect(
      await migrateWith({
        THERMOSTAT_TARGET_FEATURE: 'migration-source-temp',
        THERMOSTAT_MODE_FEATURE: 'mode-1',
        THERMOSTAT_OTHER_DEVICES: '[{"target":"migration-destination-temp","power":"power-2"},{"target":"radiator-3"}]',
      }),
    ).to.deep.equal({
      THERMOSTAT_TARGET_FEATURE: 'migration-destination-temp',
      THERMOSTAT_MODE_FEATURE: 'mode-1',
      THERMOSTAT_POWER_FEATURE: 'power-2',
      THERMOSTAT_OTHER_DEVICES: '[{"target":"radiator-3"}]',
    });
  });

  [1, 2, 3].forEach((failingWrite) => {
    it(`should end with the same thermostat when write ${failingWrite} of its params fails and the migration is started again`, async () => {
      const thermostat = await db.Device.create(
        {
          name: 'Migration thermostat',
          selector: 'migration-thermostat',
          external_id: 'thermostat:migration',
          service_id: SEEDED_SERVICE_ID,
          params: [
            { name: 'THERMOSTAT_TARGET_FEATURE', value: 'migration-source-temp' },
            { name: 'THERMOSTAT_POWER_FEATURE', value: 'power-1' },
            { name: 'THERMOSTAT_OTHER_DEVICES', value: '[{"target":"migration-destination-temp","power":"power-2"}]' },
          ],
        },
        { include: [{ model: db.DeviceParam, as: 'params' }] },
      );
      const options = {
        destination_device_selector: 'migration-destination',
        features_mapping: { 'migration-source-temp': 'migration-destination-temp' },
      };
      const { save } = db.DeviceParam.prototype;
      let writes = 0;
      const stub = sinon.stub(db.DeviceParam.prototype, 'save').callsFake(function failOnce(...args) {
        writes += 1;
        return writes === failingWrite ? Promise.reject(new Error('database busy')) : save.apply(this, args);
      });
      try {
        await assert.isRejected(deviceManager.migrate('migration-source', options), 'database busy');
      } finally {
        stub.restore();
      }
      await deviceManager.migrate('migration-source', options);

      const rows = await db.DeviceParam.findAll({ where: { device_id: thermostat.id }, raw: true });
      expect(Object.fromEntries(rows.map(({ name, value }) => [name, value]))).to.deep.equal({
        THERMOSTAT_TARGET_FEATURE: 'migration-destination-temp',
        THERMOSTAT_POWER_FEATURE: 'power-2',
        THERMOSTAT_OTHER_DEVICES: '',
      });
    });
  });

  it('should not take an absent feature for one whose selector is "null"', async () => {
    const thermostat = await db.Device.create(
      {
        name: 'Migration thermostat',
        selector: 'migration-thermostat',
        external_id: 'thermostat:migration',
        service_id: SEEDED_SERVICE_ID,
        params: [{ name: 'THERMOSTAT_OTHER_DEVICES', value: '[{"target":"radiator-2"}]' }],
      },
      { include: [{ model: db.DeviceParam, as: 'params' }] },
    );
    await db.DeviceFeature.update({ selector: 'null' }, { where: { selector: 'migration-source-binary' } });

    await deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
      features_mapping: { null: 'migration-destination-binary' },
    });

    const param = await db.DeviceParam.findOne({ where: { device_id: thermostat.id }, raw: true });
    expect(param.value).to.equal('[{"target":"radiator-2"}]');
  });

  it('should re-point a sensor list padded with whitespace', async () => {
    // Written through the API, the array may not start the value: it is still a
    // list the thermostat reads, and the migrated entry must not be lost.
    const thermostat = await db.Device.create(
      {
        name: 'Migration thermostat',
        selector: 'migration-thermostat',
        external_id: 'thermostat:migration',
        service_id: SEEDED_SERVICE_ID,
        params: [{ name: 'THERMOSTAT_TEMPERATURE_FEATURE', value: ' ["other-probe","migration-source-temp"]' }],
      },
      { include: [{ model: db.DeviceParam, as: 'params' }] },
    );

    await deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
      features_mapping: { 'migration-source-temp': 'migration-destination-temp' },
    });

    const [param] = await db.DeviceParam.findAll({ where: { device_id: thermostat.id }, raw: true });
    expect(param.value).to.equal('["other-probe","migration-destination-temp"]');
  });

  it('should migrate a device without features and with an empty mapping', async () => {
    await db.DeviceFeature.destroy({ where: { device_id: sourceDevice.id } });
    const result = await deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
    });
    expect(result).to.deep.equal({
      success: true,
      duck_db_states_migrated: 0,
      scenes_updated: [],
      dashboards_updated: [],
    });
    expect(await db.Device.findOne({ where: { selector: 'migration-source' } })).to.equal(null);
    // The in-flight guard must be released after a successful run
    expect(deviceManager.migrationsInProgress.size).to.equal(0);
  });

  it('should reject when destination_device_selector is missing', async () => {
    const promise = deviceManager.migrate('migration-source', {});
    await assert.isRejected(promise, 'destination_device_selector is required');
    // The in-flight guard must be released even after a failed run
    expect(deviceManager.migrationsInProgress.size).to.equal(0);
  });

  it('should reject the migration when the energy contracts of both devices overlap', async () => {
    await db.EnergyContract.create({
      name: 'Migration energy contract',
      selector: 'migration-energy-contract',
      valid_from: '2024-01-01',
      currency: 'EUR',
      timezone: 'Europe/Paris',
      tariff: {
        tariff_version: 1,
        components: [{ key: 'e', kind: 'consumption', rules: [], fallback: { price: 0.2 } }],
      },
      electric_meter_device_id: sourceDevice.id,
    });
    await db.EnergyContract.create({
      name: 'Destination energy contract',
      selector: 'migration-energy-contract-destination',
      valid_from: '2025-01-01',
      currency: 'EUR',
      timezone: 'Europe/Paris',
      tariff: {
        tariff_version: 1,
        components: [{ key: 'e', kind: 'consumption', rules: [], fallback: { price: 0.2 } }],
      },
      electric_meter_device_id: destinationDevice.id,
    });
    await db.duckDbBatchInsertState(sourceTempFeature.id, [
      { value: 20, created_at: new Date('2024-01-01T00:00:00.000Z') },
      { value: 21, created_at: new Date('2024-01-02T00:00:00.000Z') },
    ]);
    try {
      const promise = deviceManager.migrate('migration-source', {
        destination_device_selector: 'migration-destination',
        features_mapping: { 'migration-source-temp': 'migration-destination-temp' },
      });
      await assert.isRejected(
        promise,
        'Energy contract "Migration energy contract" overlaps "Destination energy contract" on the destination device',
      );
      // refused before any write: the history and the contracts are untouched
      expect(await countDuckDbStates(sourceTempFeature.id)).to.equal(2);
      expect(await countDuckDbStates(destinationTempFeature.id)).to.equal(0);
      const sourceContracts = await db.EnergyContract.count({ where: { electric_meter_device_id: sourceDevice.id } });
      expect(sourceContracts).to.equal(1);
      // a destination contract ended before the source one starts is not an overlap
      await db.EnergyContract.update(
        { valid_from: '2023-01-01', valid_to: '2023-12-31' },
        { where: { selector: 'migration-energy-contract-destination' } },
      );
      await deviceManager.migrate('migration-source', { destination_device_selector: 'migration-destination' });
      const moved = await db.EnergyContract.count({ where: { electric_meter_device_id: destinationDevice.id } });
      expect(moved).to.equal(2);
    } finally {
      await db.EnergyContract.destroy({ where: { selector: 'migration-energy-contract-destination' } });
    }
  });

  it('should reject a concurrent migration of the same source device', async () => {
    deviceManager.migrationsInProgress.add('migration-source');
    const promise = deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
    });
    await assert.isRejected(promise, 'A migration is already in progress for device migration-source');
  });

  it('should reject a concurrent migration towards the same destination device', async () => {
    // Another migration is running towards this destination: its feature
    // snapshot would go stale if a second one started
    deviceManager.migrationsInProgress.add('migration-destination');
    const promise = deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
    });
    await assert.isRejected(promise, 'A migration is already in progress for device migration-destination');
  });

  it('should reject the migration of a device being deleted in the background', async () => {
    deviceManager.devicesBeingDestroyed.set('another-device-id', { selector: 'another-device' });
    deviceManager.devicesBeingDestroyed.set(destinationDevice.id, { selector: 'migration-destination' });
    const promise = deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
    });
    await assert.isRejected(promise, 'Device migration-destination is being deleted');
    // refused before the migration takes its locks
    expect(deviceManager.migrationsInProgress.size).to.equal(0);
  });

  it('should reject when the source device does not exist', async () => {
    const promise = deviceManager.migrate('does-not-exist', {
      destination_device_selector: 'migration-destination',
    });
    await assert.isRejected(promise, 'Device not found');
  });

  it('should reject when the destination device does not exist', async () => {
    const promise = deviceManager.migrate('migration-source', {
      destination_device_selector: 'does-not-exist',
    });
    await assert.isRejected(promise, 'Destination device not found');
  });

  it('should reject when source and destination are the same device', async () => {
    const promise = deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-source',
    });
    await assert.isRejected(promise, 'Source and destination devices must be different');
  });

  it('should reject when the destination belongs to the same service', async () => {
    await db.Device.update({ service_id: SEEDED_SERVICE_ID }, { where: { id: destinationDevice.id } });
    const promise = deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
    });
    await assert.isRejected(promise, 'Destination device must belong to another service');
  });

  it('should reject when a mapping key is not a source feature', async () => {
    const promise = deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
      features_mapping: { 'not-a-source-feature': 'migration-destination-temp' },
    });
    await assert.isRejected(promise, 'Feature not-a-source-feature does not belong to device migration-source');
  });

  it('should reject when a mapping value is not a destination feature', async () => {
    const promise = deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
      features_mapping: { 'migration-source-temp': 'not-a-destination-feature' },
    });
    await assert.isRejected(
      promise,
      'Feature not-a-destination-feature does not belong to device migration-destination',
    );
  });

  it('should reject when a destination feature is used twice', async () => {
    const promise = deviceManager.migrate('migration-source', {
      destination_device_selector: 'migration-destination',
      features_mapping: {
        'migration-source-temp': 'migration-destination-temp',
        'migration-source-binary': 'migration-destination-temp',
      },
    });
    await assert.isRejected(promise, 'Feature migration-destination-temp is used twice as a destination');
  });
});

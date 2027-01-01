const { EVENTS, JOB_TYPES } = require('../../utils/constants');
const { eventFunctionWrapper } = require('../../utils/functionsWrapper');

// Categories of DeviceFeatures
const CameraManager = require('./camera');
const MusicManager = require('./music');
const LightManager = require('./light');
const TemperatureSensorManager = require('./temperature-sensor');
const HumiditySensorManager = require('./humidity-sensor');
const SwitchManager = require('./switch');
const EnergySensorManager = require('./energy-sensor');

// Functions
const { add } = require('./device.add');
const { addFeature } = require('./device.addFeature');
const { addParam } = require('./device.addParam');
const { create } = require('./device.create');
const { destroy } = require('./device.destroy');
const { destroyAfterStatesPurge } = require('./device.destroyAfterStatesPurge');
const { purgeStatesThenDestroy } = require('./device.purgeStatesThenDestroy');
const { waitForBackgroundDeletion } = require('./device.waitForBackgroundDeletion');
const { checkNotBeingDestroyed } = require('./device.checkNotBeingDestroyed');
const { init } = require('./device.init');
const { get } = require('./device.get');
const { getBySelector } = require('./device.getBySelector');
const { getDeviceFeaturesAggregates } = require('./device.getDeviceFeaturesAggregates');
const { getDeviceFeaturesAggregatesMulti } = require('./device.getDeviceFeaturesAggregatesMulti');
const { getDeviceFeatureStates } = require('./device.getDeviceFeatureStates');
const { getDeviceStatesHistory } = require('./device.getDeviceStatesHistory');
const { exportStatesToCsv } = require('./device.exportStatesToCsv');
const { onPurgeStatesEvent } = require('./device.onPurgeStatesEvent');
const { purgeStates } = require('./device.purgeStates');
const { purgeStatesByFeatureId } = require('./device.purgeStatesByFeatureId');
const { poll } = require('./device.poll');
const { pollAll } = require('./device.pollAll');
const { saveState } = require('./device.saveState');
const { saveHistoricalState } = require('./device.saveHistoricalState');
const { saveStringState } = require('./device.saveStringState');
const { setParam } = require('./device.setParam');
const { setValue } = require('./device.setValue');
const { syncFeatureSupportedOptions } = require('./device.syncFeatureSupportedOptions');
const { setupPoll } = require('./device.setupPoll');
const { newStateEvent } = require('./device.newStateEvent');
const { notify } = require('./device.notify');
const { checkBatteries } = require('./device.checkBatteries');
const { migrateFromSQLiteToDuckDb } = require('./device.migrateFromSQLiteToDuckDb');
const { getDuckDbMigrationState } = require('./device.getDuckDbMigrationState');
const { getDeviceStatesSize } = require('./device.getDeviceStatesSize');
const { getStatesStats } = require('./device.getStatesStats');
const { purgeAllSqliteStates } = require('./device.purgeAllSqliteStates');
const { purgeOrphanedDuckDbStates } = require('./device.purgeOrphanedDuckDbStates');
const { updateFeature } = require('./device.updateFeature');
const { saveMultipleHistoricalStates } = require('./device.saveMultipleHistoricalStates');
const { replaceHistoricalStatesFrom } = require('./device.replaceHistoricalStatesFrom');
const { getOldestStateFromDeviceFeatures } = require('./device.getOldestStateFromDeviceFeatures');
const { destroyParam } = require('./device.destroyParam');
const { destroyStatesFrom } = require('./device.destroyStatesFrom');
const { migrate } = require('./device.migrate');

const DeviceManager = function DeviceManager(
  eventManager,
  messageManager,
  stateManager,
  serviceManager,
  roomManager,
  variable,
  job,
  brain,
  user,
) {
  this.eventManager = eventManager;
  this.messageManager = messageManager;
  this.stateManager = stateManager;
  this.serviceManager = serviceManager;
  this.roomManager = roomManager;
  this.variable = variable;
  this.job = job;
  this.brain = brain;
  this.user = user;

  this.STATES_TO_PURGE_PER_DEVICE_FEATURE_CLEAN_BATCH = 1000;
  this.WAIT_TIME_BETWEEN_DEVICE_FEATURE_CLEAN_BATCH = 100;
  this.MAX_NUMBER_OF_STATES_ALLOWED_TO_DELETE_DEVICE = 5000;
  // A device goes on saving states while its history is purged before its deletion: when it
  // saved more than the limit above meanwhile, they are purged again, at most this many times
  this.MAX_STATES_PURGES_TO_DELETE_DEVICE = 5;
  this.DUCKDB_STATES_PURGE_MAX_TIME_SLICES = 200;
  // A CSV export has no size limit, but it is read and written chunk by chunk:
  // this is the most states one chunk can hold, whatever the caller asks. At
  // roughly 60 bytes per line, a chunk stays around 1.5 MB, which a low-power
  // machine like a Raspberry Pi can build and send without trouble — however
  // long the exported period is.
  this.MAX_STATES_PER_CSV_EXPORT_CHUNK = 25000;
  // Between two streamed chunks of a whole-file export, the route pauses this long
  // so the other readers (charts, history…) get their turn on the serialized DuckDB
  // read connection: a multi-year export must not freeze the rest of the instance.
  this.CSV_EXPORT_PAUSE_BETWEEN_CHUNKS_IN_MS = 25;
  // When a NON-paginated export goes through Gladys Plus, the whole answer travels
  // over the encrypted websocket in one message, which cannot carry an arbitrarily
  // large payload: the same limit as the log download is applied, and a bigger
  // export is told to use the max_states pagination instead (which the web client
  // always does).
  this.MAX_CSV_EXPORT_SIZE_THROUGH_GATEWAY_IN_BYTES = 256 * 1024;
  // Also the target size of a purge slice: a single DELETE of a million states on a
  // multi-GB history holds the write connection for minutes and inflates the file.
  this.DUCKDB_STATES_PURGE_SINGLE_DELETE_THRESHOLD = 200000;
  // The orphaned-states purge sleeps this many times the duration of each
  // slice (at least the minimum below), so it only ever uses a fraction of
  // the CPU/disk/write connection
  this.ORPHANED_STATES_PURGE_PAUSE_FACTOR = 5;
  this.ORPHANED_STATES_PURGE_MIN_PAUSE_IN_MS = 1000;
  // A device migration moves its history in slices of roughly this many states, so the
  // memory a single statement needs stays bounded whatever the size of the database.
  this.DUCKDB_STATES_MIGRATE_STATES_PER_SLICE = 200000;
  this.DUCKDB_STATES_MIGRATE_MAX_TIME_SLICES = 200;
  // Between two slices the migration sleeps as long as the slice took, so it never uses
  // more than about half of the disk, the CPU and the DuckDB write connection: unlike the
  // orphaned-states purge it is a foreground gesture, the user is waiting for it.
  this.DUCKDB_STATES_MIGRATE_PAUSE_FACTOR = 1;
  this.DUCKDB_STATES_MIGRATE_MIN_PAUSE_IN_MS = 100;
  this.DUCKDB_STATES_MIGRATE_MAX_PAUSE_IN_MS = 5000;
  // The size of the history of each feature, shown on the device pages, needs a full
  // scan of the history: its result is kept this long, and corrected on a purge.
  this.FEATURES_STATES_SIZE_CACHE_DURATION_IN_MS = 60 * 60 * 1000;
  this.featuresStatesSizeCache = null;
  this.featuresStatesSizeInFlight = null;
  this.featuresStatesSizeGeneration = 0;
  // The devices list flags the verbose devices from the states saved in their history
  // over this period. A feature is verbose when it saved at least this many states in
  // the period: one every 10 seconds on average over 24 hours. One per minute is the
  // normal pace of an energy meter (e.g. a Linky TIC module) and weighs little.
  this.STATES_STATS_PERIOD_IN_HOURS = 24;
  this.VERBOSE_DEVICE_FEATURE_MIN_STATES = 24 * 60 * 6;
  this.STATES_STATS_CACHE_DURATION_IN_MS = 5 * 60 * 1000;
  this.statesStatsCache = null;
  this.statesStatsInFlight = null;

  // initialize all types of device feature categories
  this.camera = new CameraManager(this.stateManager, messageManager, eventManager, serviceManager, this);
  this.music = new MusicManager(this.stateManager, serviceManager);
  this.lightManager = new LightManager(eventManager, messageManager, this);
  this.temperatureSensorManager = new TemperatureSensorManager(eventManager, messageManager, this);
  this.humiditySensorManager = new HumiditySensorManager(eventManager, messageManager, this);
  this.switchManager = new SwitchManager(eventManager, stateManager, messageManager, this);
  this.energySensorManager = new EnergySensorManager(stateManager);

  this.purgeStatesByFeatureId = this.job.wrapper(
    JOB_TYPES.DEVICE_STATES_PURGE_SINGLE_FEATURE,
    this.purgeStatesByFeatureId.bind(this),
  );

  this.purgeAllSqliteStates = this.job.wrapper(
    JOB_TYPES.DEVICE_STATES_PURGE_ALL_SQLITE_STATES,
    this.purgeAllSqliteStates.bind(this),
  );

  this.purgeOrphanedDuckDbStates = this.job.wrapper(
    JOB_TYPES.DEVICE_STATES_PURGE_ORPHANED_DUCKDB_STATES,
    this.purgeOrphanedDuckDbStates.bind(this),
  );

  this.devicesByPollFrequency = {};

  this.migrateFromSQLiteToDuckDb = this.job.wrapper(
    JOB_TYPES.MIGRATE_SQLITE_TO_DUCKDB,
    this.migrateFromSQLiteToDuckDb.bind(this),
  );

  this.migrate = this.job.wrapper(JOB_TYPES.DEVICE_MIGRATE, this.migrate.bind(this));
  // Selectors of devices with a migration in flight, to reject concurrent
  // migrations of the same source (e.g. a client-timeout retry)
  this.migrationsInProgress = new Set();
  // Devices being deleted in the background, once their states are purged, by device id
  // (device.destroyAfterStatesPurge.js), and the ids of the devices deleted that way since
  // Gladys started (device.checkNotBeingDestroyed.js)
  this.devicesBeingDestroyed = new Map();
  this.devicesDestroyedInBackground = new Set();
  // The end of each background deletion, by device id, for the callers that wait for it
  // (device.waitForBackgroundDeletion.js)
  this.backgroundDeletions = new Map();
  this.purgeStatesThenDestroy = this.job.wrapper(JOB_TYPES.DEVICE_DESTROY, this.purgeStatesThenDestroy.bind(this));

  // listen to events
  this.eventManager.on(EVENTS.DEVICE.NEW_STATE, this.newStateEvent.bind(this));
  this.eventManager.on(EVENTS.DEVICE.NEW, eventFunctionWrapper(this.create.bind(this)));
  this.eventManager.on(EVENTS.DEVICE.ADD_FEATURE, eventFunctionWrapper(this.addFeature.bind(this)));
  this.eventManager.on(EVENTS.DEVICE.ADD_PARAM, eventFunctionWrapper(this.addParam.bind(this)));
  this.eventManager.on(EVENTS.DEVICE.PURGE_STATES, eventFunctionWrapper(this.onPurgeStatesEvent.bind(this)));
  this.eventManager.on(
    EVENTS.DEVICE.PURGE_STATES_SINGLE_FEATURE,
    eventFunctionWrapper(this.purgeStatesByFeatureId.bind(this)),
  );
  this.eventManager.on(EVENTS.DEVICE.CHECK_BATTERIES, eventFunctionWrapper(this.checkBatteries.bind(this)));
  this.eventManager.on(
    EVENTS.DEVICE.MIGRATE_FROM_SQLITE_TO_DUCKDB,
    eventFunctionWrapper(this.migrateFromSQLiteToDuckDb.bind(this)),
  );
  this.eventManager.on(
    EVENTS.DEVICE.PURGE_ALL_SQLITE_STATES,
    eventFunctionWrapper(this.purgeAllSqliteStates.bind(this)),
  );
  this.eventManager.on(
    EVENTS.DEVICE.PURGE_ORPHANED_DUCKDB_STATES,
    eventFunctionWrapper(this.purgeOrphanedDuckDbStates.bind(this)),
  );
};

DeviceManager.prototype.add = add;
DeviceManager.prototype.addFeature = addFeature;
DeviceManager.prototype.addParam = addParam;
DeviceManager.prototype.create = create;
DeviceManager.prototype.destroy = destroy;
DeviceManager.prototype.destroyAfterStatesPurge = destroyAfterStatesPurge;
DeviceManager.prototype.purgeStatesThenDestroy = purgeStatesThenDestroy;
DeviceManager.prototype.waitForBackgroundDeletion = waitForBackgroundDeletion;
DeviceManager.prototype.checkNotBeingDestroyed = checkNotBeingDestroyed;
DeviceManager.prototype.init = init;
DeviceManager.prototype.get = get;
DeviceManager.prototype.getBySelector = getBySelector;
DeviceManager.prototype.getDeviceFeaturesAggregates = getDeviceFeaturesAggregates;
DeviceManager.prototype.getDeviceFeaturesAggregatesMulti = getDeviceFeaturesAggregatesMulti;
DeviceManager.prototype.getDeviceFeatureStates = getDeviceFeatureStates;
DeviceManager.prototype.getDeviceStatesHistory = getDeviceStatesHistory;
DeviceManager.prototype.exportStatesToCsv = exportStatesToCsv;
DeviceManager.prototype.onPurgeStatesEvent = onPurgeStatesEvent;
DeviceManager.prototype.purgeStates = purgeStates;
DeviceManager.prototype.purgeStatesByFeatureId = purgeStatesByFeatureId;
DeviceManager.prototype.poll = poll;
DeviceManager.prototype.pollAll = pollAll;
DeviceManager.prototype.newStateEvent = newStateEvent;
DeviceManager.prototype.saveState = saveState;
DeviceManager.prototype.saveHistoricalState = saveHistoricalState;
DeviceManager.prototype.saveStringState = saveStringState;
DeviceManager.prototype.setParam = setParam;
DeviceManager.prototype.setupPoll = setupPoll;
DeviceManager.prototype.setValue = setValue;
DeviceManager.prototype.syncFeatureSupportedOptions = syncFeatureSupportedOptions;
DeviceManager.prototype.notify = notify;
DeviceManager.prototype.checkBatteries = checkBatteries;
DeviceManager.prototype.migrateFromSQLiteToDuckDb = migrateFromSQLiteToDuckDb;
DeviceManager.prototype.getDuckDbMigrationState = getDuckDbMigrationState;
DeviceManager.prototype.getDeviceStatesSize = getDeviceStatesSize;
DeviceManager.prototype.getStatesStats = getStatesStats;
DeviceManager.prototype.purgeAllSqliteStates = purgeAllSqliteStates;
DeviceManager.prototype.purgeOrphanedDuckDbStates = purgeOrphanedDuckDbStates;
DeviceManager.prototype.updateFeature = updateFeature;
DeviceManager.prototype.saveMultipleHistoricalStates = saveMultipleHistoricalStates;
DeviceManager.prototype.replaceHistoricalStatesFrom = replaceHistoricalStatesFrom;
DeviceManager.prototype.getOldestStateFromDeviceFeatures = getOldestStateFromDeviceFeatures;
DeviceManager.prototype.destroyParam = destroyParam;
DeviceManager.prototype.destroyStatesFrom = destroyStatesFrom;
DeviceManager.prototype.migrate = migrate;

module.exports = DeviceManager;

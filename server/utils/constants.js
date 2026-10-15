const STATE = {
  ON: 1,
  OFF: 0,
};

const BUTTON_STATUS = {
  CLICK: 1,
  DOUBLE_CLICK: 2,
  LONG_CLICK_PRESS: 3,
  LONG_CLICK_RELEASE: 4,
  HOLD_CLICK: 5,
  LONG_CLICK: 6,
  ON: 7,
  OFF: 8,
  BRIGHTNESS_MOVE_DOWN: 9,
  BRIGHTNESS_MOVE_UP: 10,
  BRIGHTNESS_STOP: 11,
  ARROW_LEFT_CLICK: 12,
  ARROW_RIGHT_CLICK: 13,
  ARROW_LEFT_HOLD: 14,
  ARROW_RIGHT_HOLD: 15,
  ARROW_LEFT_RELEASE: 16,
  ARROW_RIGHT_RELEASE: 17,
  TRIPLE: 18,
  QUADRUPLE: 19,
  RELEASE: 20,
  MANY: 21,
  SHAKE: 22,
  THROW: 23,
  WAKEUP: 24,
  FALL: 25,
  TAP: 26,
  SLIDE: 27,
  FLIP_180: 28,
  FLIP_90: 29,
  ROTATE_LEFT: 30,
  ROTATE_RIGHT: 31,
  VIBRATION: 32,
  TILT: 33,
  DROP: 34,
  EMERGENCY: 35,
  DISARM: 36,
  ARM_DAY_ZONES: 37,
  ARM_ALL_ZONES: 38,
  ON_PRESS: 39,
  ON_HOLD: 40,
  UP_PRESS: 41,
  UP_HOLD: 42,
  DOWN_PRESS: 43,
  DOWN_HOLD: 44,
  OFF_PRESS: 45,
  OFF_HOLD: 46,
  INITIAL_PRESS: 47,
  LONG_PRESS: 48,
  SHORT_RELEASE: 49,
  LONG_RELEASE: 50,
  DOUBLE_PRESS: 51,
  TOGGLE: 52,
  TOGGLE_HOLD: 53,
  BRIGHTNESS_UP_CLICK: 54,
  BRIGHTNESS_UP_HOLD: 55,
  BRIGHTNESS_UP_RELEASE: 56,
  BRIGHTNESS_DOWN_CLICK: 57,
  BRIGHTNESS_DOWN_HOLD: 58,
  BRIGHTNESS_DOWN_RELEASE: 59,
  PRESSED: 60,
  SINGLE_LEFT: 61,
  SINGLE_RIGHT: 62,
  SINGLE_BOTH: 63,
  DOUBLE_LEFT: 64,
  DOUBLE_RIGHT: 65,
  DOUBLE_BOTH: 66,
  TRIPLE_LEFT: 67,
  TRIPLE_RIGHT: 68,
  TRIPLE_BOTH: 69,
  HOLD_LEFT: 70,
  HOLD_RIGHT: 71,
  HOLD_BOTH: 72,
  SINGLE_PLUS: 73,
  SINGLE_CENTER: 74,
  SINGLE_MINUS: 75,
  DOUBLE_PLUS: 76,
  DOUBLE_CENTER: 77,
  DOUBLE_MINUS: 78,
  HOLD_PLUS: 79,
  HOLD_CENTER: 80,
  HOLD_MINUS: 81,
  RELEASE_PLUS: 82,
  RELEASE_CENTER: 83,
  RELEASE_MINUS: 84,
  ON_DOUBLE: 85,
  OFF_DOUBLE: 86,
  ARM_NIGHT_ZONES: 87,
  EXIT_DELAY: 88,
  SINGLE_BUTTON_1: 89,
  DOUBLE_BUTTON_1: 90,
  LONG_BUTTON_1: 91,
  TRIPLE_BUTTON_1: 92,
  SINGLE_BUTTON_2: 93,
  DOUBLE_BUTTON_2: 94,
  LONG_BUTTON_2: 95,
  TRIPLE_BUTTON_2: 96,
  SINGLE_BUTTON_3: 97,
  DOUBLE_BUTTON_3: 98,
  LONG_BUTTON_3: 99,
  TRIPLE_BUTTON_3: 100,
  SINGLE_BUTTON_4: 101,
  DOUBLE_BUTTON_4: 102,
  LONG_BUTTON_4: 103,
  TRIPLE_BUTTON_4: 104,
};

const BUTTON_PUSH = {
  PRESSED: 1,
};

const COVER_STATE = {
  STOP: 0,
  OPEN: 1,
  CLOSE: -1,
};

const LOCK = {
  ACTION: {
    UNLOCK: 0,
    LOCK: 1,
  },
  STATE: {
    UNLOCKED: 0,
    LOCKED: 1,
    ACTIVITY: 2,
    ERROR: 3,
  },
};

const SIREN_LMH_VOLUME = {
  LOW: 0,
  MEDIUM: 1,
  HIGH: 2,
};

// Which effect a siren produces while it is alarming. Shared by the two siren enum feature types:
// SIREN.ALARM_MODE (command: the effect the siren must produce the next time it is triggered) and
// SIREN.ALARM_STATE (read-only: the effect it is producing right now, IDLE when it is silent).
// Zigbee's IAS WD cluster splits the same information over two fields (warning mode + strobe), but
// the sirens exposing it publish a single combined value, which this enum mirrors so the mapping
// stays lossless. A siren supporting only part of the list declares its subset with
// supported_options; IDLE stays meaningful on ALARM_MODE for sirens that can be set to stay quiet.
const SIREN_MODE = {
  IDLE: 0,
  SOUND: 1,
  LIGHT: 2,
  SOUND_AND_LIGHT: 3,
};

const AC_MODE = {
  AUTO: 0,
  COOLING: 1,
  HEATING: 2,
  DRYING: 3,
  FAN: 4,
};

// Canonical values of the camera "move" feature (spec docs/specs/camera-ptz-control.md, A.2).
// A movement value (1..6) starts a bounded move or one step; STOP (0) halts all movement and is
// always supported (never listed in supported_options — options declare the movements only).
const CAMERA_MOVE = {
  STOP: 0,
  PAN_LEFT: 1,
  PAN_RIGHT: 2,
  TILT_UP: 3,
  TILT_DOWN: 4,
  ZOOM_IN: 5,
  ZOOM_OUT: 6,
};

const THERMOSTAT_MODE = {
  OFF: 0,
  HEATING: 1,
  COOLING: 2,
  AUTO: 3,
};

const THERMOSTAT_OPERATING_STATE = {
  IDLE: 0,
  HEATING: 1,
  COOLING: 2,
};

// Which temperature a thermostat aims for, as opposed to THERMOSTAT_MODE, which says
// what the machine does (off, heating, cooling). The two compose: a thermostat in
// heating mode follows a programme whose 07:00 point is COMFORT. This is the
// hvac_mode / preset_mode split of Home Assistant and the system_mode / preset split
// of Zigbee TRVs, and it is what makes a weekly schedule expressible — "heating" is
// not something that can be put in a time slot.
// SCHEDULE means "follow the weekly programme", like preset: auto on Zigbee2MQTT.
// There is no OFF: stopping is a mode, and THERMOSTAT_MODE.OFF already carries it.
// Values are append-only: an existing integer never changes meaning, because it is
// stored in device states and hard-coded in users' scenes.
const THERMOSTAT_PRESET = {
  SCHEDULE: 0,
  FROST: 1,
  AWAY: 2,
  ECO: 3,
  NIGHT: 4,
  COMFORT: 5,
};

// The preset actually in force on a thermostat, as opposed to THERMOSTAT_PRESET,
// which is the standing choice: while the thermostat follows its programme, that
// choice reads SCHEDULE whatever the current point is, so it never changes when
// the programme moves on and no scene can start on it. This one does. The values
// are THERMOSTAT_PRESET's, SCHEDULE aside — a programme is never in force, one of
// its points is — and 0 says the thermostat is stopped, by its mode or by an Off
// point of the programme. Values are append-only, as above.
const THERMOSTAT_ACTIVE_PRESET = {
  OFF: 0,
  FROST: 1,
  AWAY: 2,
  ECO: 3,
  NIGHT: 4,
  COMFORT: 5,
};

const FAN_MODE = {
  OFF: 0,
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  AUTO: 4,
};

const FAN_AIRFLOW_DIRECTION = {
  FORWARD: 0,
  REVERSE: 1,
};

// Fan oscillation modes (bitmap, same encoding as Matter FanControl RockSetting)
const FAN_ROCK_SETTING = {
  OFF: 0,
  LEFT_RIGHT: 1,
  UP_DOWN: 2,
  LEFT_RIGHT_AND_UP_DOWN: 3,
  ROUND: 4,
  LEFT_RIGHT_AND_ROUND: 5,
  UP_DOWN_AND_ROUND: 6,
  ALL: 7,
};

// Fan wind emulation modes (bitmap, same encoding as Matter FanControl WindSetting)
const FAN_WIND_SETTING = {
  OFF: 0,
  SLEEP: 1,
  NATURAL: 2,
  SLEEP_AND_NATURAL: 3,
};

const AC_FAN_SPEED = {
  AUTO: 0,
  LOW: 1,
  LOW_MID: 2,
  MID: 3,
  MID_HIGH: 4,
  HIGH: 5,
  QUIET: 6,
  TURBO: 7,
};

const AC_SWING_HORIZONTAL = {
  OFF: 0,
  SWING: 1,
  POSITION_1: 2,
  POSITION_2: 3,
  POSITION_3: 4,
  POSITION_4: 5,
  POSITION_5: 6,
  SWING_OPPOSITE: 7,
};

const AC_SWING_VERTICAL = {
  OFF: 0,
  SWING: 1,
  POSITION_1: 2,
  POSITION_2: 3,
  POSITION_3: 4,
  POSITION_4: 5,
  POSITION_5: 6,
};

const PILOT_WIRE_MODE = {
  OFF: 0,
  FROST_PROTECTION: 1,
  ECO: 2,
  COMFORT_1: 3,
  COMFORT_2: 4,
  COMFORT: 5,
};

// Playback state of a music player (capabilities/music.md, section 1). PAUSED/PLAYING predate
// the two others and are kept as published; IDLE = nothing loaded or playback stopped,
// BUFFERING is reported only. Writing 0/1/2 pauses/plays/stops when the feature is writable.
const MUSIC_PLAYBACK_STATE = {
  PLAYING: 1,
  PAUSED: 0,
  IDLE: 2,
  BUFFERING: 3,
};

// Repeat mode of a music player: OFF, ALL (the queue), ONE (the current track).
const MUSIC_REPEAT_MODE = {
  OFF: 0,
  ALL: 1,
  ONE: 2,
};

// Types of the MediaItem objects served by the on-demand music catalog
// (capabilities/music.md, section 4.2): never a vendor label.
const MUSIC_MEDIA_TYPES = {
  TRACK: 'track',
  ALBUM: 'album',
  ARTIST: 'artist',
  PLAYLIST: 'playlist',
  RADIO: 'radio',
  FOLDER: 'folder',
};

// Playback modes of a music play command: REPLACE replaces the current
// playback (every integration), NEXT/APPEND enqueue (integrations declaring
// `music.append` in their manifest).
const MUSIC_PLAY_MODES = {
  REPLACE: 'replace',
  NEXT: 'next',
  APPEND: 'append',
};

const OPENING_SENSOR_STATE = {
  OPEN: 0,
  CLOSE: 1,
};

// Used by the Tuya ME201WZ in Zigbee2mqtt
const LIQUID_STATE = {
  LOW: 0,
  NORMAL: 1,
  HIGH: 2,
};

// Used by the SONOFF SWV in Zigbee2mqtt
const WATER_VALVE_CURRENT_DEVICE_STATUS = {
  NORMAL_STATE: 0,
  WATER_SHORTAGE: 1,
  WATER_LEAKAGE: 2,
  WATER_SHORTAGE_AND_WATER_LEAKAGE: 3,
};

// How contaminated a smoke detector's sensing chamber is: from a clean detector to one so
// dirty it can no longer be trusted. Names and integers are Matter's ContaminationStateEnum
// (Smoke CO Alarm cluster), so a Matter detector maps onto it without conversion.
// Values are append-only: an existing integer never changes meaning, it is stored in device
// states and hard-coded in users' scenes.
const CONTAMINATION_STATE = {
  NORMAL: 0,
  LOW: 1,
  WARNING: 2,
  CRITICAL: 3,
};

// Operating modes of a domestic hot water appliance. This is the full generic set:
// an appliance supporting only some of them declares its subset through the
// supported_options of its `mode` feature, never by narrowing this enum.
// Values are append-only: an existing integer never changes meaning, because it is
// stored in device states and hard-coded in users' scenes.
const WATER_HEATER_MODE = {
  OFF: 0, // appliance stopped (frost protection may remain active)
  AUTO: 1, // the appliance decides, learning the household's consumption
  ECO: 2, // energy-saving mode: heat-pump-only on a heat-pump appliance,
  // consumption learning on a plain electric tank
  BOOST: 3, // the fastest heating the appliance is capable of
  MANUAL: 4, // fixed setpoint, no learning
  AWAY: 5, // holiday / away, minimum temperature kept
  PROGRAM: 6, // follows the schedule stored in the appliance
};

const LEVEL_MATTER_STATE = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

const VACUUM_CLEANER_STATE = {
  STOPPED: 0,
  RUNNING: 1,
  PAUSED: 2,
  ERROR: 3,
  RETURNING_TO_DOCK: 4,
  CHARGING: 5,
  DOCKED: 6,
};

const VACUUM_CLEANER_MODE = {
  IDLE: 0,
  CLEANING: 1,
  MAPPING: 2,
};

const VACUUM_CLEANER_CLEAN_MODE = {
  AUTO: 0,
  QUICK: 1,
  QUIET: 2,
  LOW_NOISE: 3,
  DEEP_CLEAN: 4,
  VACUUM: 5,
  MOP: 6,
};

// Generic charging station connector status - values align with OCPP 2.0.1/
// 2.1's StatusNotification.connectorStatus field, reported independently of
// any charging session. Not itself protocol-specific: any charging station
// integration (OCPP-based or not) reporting a comparable connector
// availability can map onto it.
// Source (OCPP 2.0.1's own data-dictionary type name for this field is
// ConnectorStatusEnumType, not reproduced verbatim on every third-party
// reference site - verified against implementation source instead):
// https://github.com/lorenzodonini/ocpp-go/blob/master/ocpp2.0.1/availability/status_notification.go
const CHARGING_STATION_CONNECTOR_STATUS = {
  AVAILABLE: 0,
  OCCUPIED: 1,
  RESERVED: 2,
  UNAVAILABLE: 3,
  FAULTED: 4,
};

// Generic charging session state - values align with OCPP 2.0.1/2.1's
// TransactionEvent.transactionInfo.chargingState field. Only meaningful
// while a charging session/transaction is in progress
// (CHARGING_STATION_CONNECTOR_STATUS is OCCUPIED); has no value the rest of
// the time.
// Source (OCPP 2.0.1's own data-dictionary type name for this field is
// ChargingStateEnumType, not reproduced verbatim on every third-party
// reference site - verified against implementation source instead):
// https://github.com/lorenzodonini/ocpp-go/blob/master/ocpp2.0.1/transactions/transaction_event.go
//
// OCPP 1.6 integrations report a single, more granular ChargePointStatus and
// must split it across both enums:
//   Available      -> CONNECTOR_STATUS.AVAILABLE
//   Preparing      -> CONNECTOR_STATUS.OCCUPIED   + CHARGING_STATE.EV_CONNECTED
//   Charging       -> CONNECTOR_STATUS.OCCUPIED   + CHARGING_STATE.CHARGING
//   SuspendedEVSE  -> CONNECTOR_STATUS.OCCUPIED   + CHARGING_STATE.PAUSED_BY_CHARGER
//   SuspendedEV    -> CONNECTOR_STATUS.OCCUPIED   + CHARGING_STATE.PAUSED_BY_VEHICLE
//   Finishing      -> CONNECTOR_STATUS.OCCUPIED   + CHARGING_STATE.IDLE
//   Reserved       -> CONNECTOR_STATUS.RESERVED
//   Unavailable    -> CONNECTOR_STATUS.UNAVAILABLE
//   Faulted        -> CONNECTOR_STATUS.FAULTED
//
// DISCHARGING is not part of OCPP 2.0.1 (so not covered by the source link
// above) and is therefore not in that mapping: it comes from OCPP 2.1, which
// added Discharging to ChargingStateEnumType, and matches Matter Energy EVSE's
// PluggedInDischarging. It covers the vehicle feeding energy back (V2G/V2L).
const CHARGING_STATION_CHARGING_STATE = {
  CHARGING: 0,
  EV_CONNECTED: 1,
  PAUSED_BY_VEHICLE: 2,
  PAUSED_BY_CHARGER: 3,
  IDLE: 4,
  DISCHARGING: 5,
};

const USER_ROLE = {
  ADMIN: 'admin',
  HABITANT: 'habitant',
  GUEST: 'guest',
};

const AVAILABLE_LANGUAGES = {
  EN: 'en',
  FR: 'fr',
  DE: 'de',
  ES: 'es',
};

const SESSION_TOKEN_TYPES = {
  ACCESS_TOKEN: 'access_token',
  REFRESH_TOKEN: 'refresh_token',
  API_KEY: 'api_key',
};

const SERVICE_STATUS = {
  UNKNOWN: 'UNKNOWN',
  ENABLED: 'ENABLED',
  DISABLED: 'DISABLED',
  LOADING: 'LOADING',
  RUNNING: 'RUNNING',
  DEGRADED: 'DEGRADED',
  STOPPED: 'STOPPED',
  ERROR: 'ERROR',
};

const SERVICE_TYPES = {
  INTERNAL: 'internal',
  EXTERNAL: 'external',
};

const CALENDAR_TYPES = {
  CALDAV: 'CALDAV',
  WEBCAL: 'WEBCAL',
  EXTERNAL: 'EXTERNAL',
};

// Sentinel value of the `service` property of the message scene actions
// ("send message", "send message with camera", "ask the AI"): keep the
// message in the Gladys conversation only, without forwarding it to a single
// external messaging channel. A service name is a slug, so a real service can
// never collide with this value. The other two cases of that property are a
// service name (send through this channel only) and its absence, the
// historical behaviour: broadcast to every channel the user configured.
const MESSAGE_GLADYS_ONLY_SERVICE = '__gladys_only__';

// Browse categories of the integration catalog (docs/specs/
// integration-catalog-categories.md): display metadata describing the domain
// of use, fully decoupled from the technical `type` of an integration. The
// array order is the sidebar order. Shared with the frontend (single source
// of truth of the controlled vocabulary on the instance side); the canonical
// enum used by the store indexer lives in GladysAssistant/integration-store
// and is mirrored in lib/external-integration/manifest.schema.json.
const INTEGRATION_CATALOG_CATEGORIES = [
  'climate',
  'lighting',
  'energy',
  'security',
  'multimedia',
  'appliances',
  'environment',
  'protocols',
  'network',
  'notifications',
  'assistants',
  'services',
  'transport',
  'vehicles',
  'servers',
  'leisure',
];

// The timezone of the instance when the TIMEZONE system setting is not set: the
// scene engine evaluates its triggers in it, and the full-day events of the
// calendar integrations are stored at its midnights — one constant, so that
// both stay aligned.
const DEFAULT_TIMEZONE = 'Europe/Paris';

const SYSTEM_VARIABLE_NAMES = {
  DEVICE_STATE_HISTORY_IN_DAYS: 'DEVICE_STATE_HISTORY_IN_DAYS',
  DEVICE_AGGREGATE_STATE_HISTORY_IN_DAYS: 'DEVICE_AGGREGATE_STATE_HISTORY_IN_DAYS',
  DEVICE_STATE_MONTHLY_AGGREGATES_RETENTION_IN_DAYS: 'DEVICE_STATE_MONTHLY_AGGREGATES_RETENTION_IN_DAYS',
  DEVICE_STATE_DAILY_AGGREGATES_RETENTION_IN_DAYS: 'DEVICE_STATE_DAILY_AGGREGATES_RETENTION_IN_DAYS',
  DEVICE_STATE_HOURLY_AGGREGATES_RETENTION_IN_DAYS: 'DEVICE_STATE_HOURLY_AGGREGATES_RETENTION_IN_DAYS',
  DEVICE_STATE_NUMBER_OF_HOURS_BEFORE_STATE_IS_OUTDATED: 'DEVICE_STATE_NUMBER_OF_HOURS_BEFORE_STATE_IS_OUTDATED',
  GLADYS_GATEWAY_BACKUP_KEY: 'GLADYS_GATEWAY_BACKUP_KEY',
  GLADYS_GATEWAY_USERS_KEYS: 'GLADYS_GATEWAY_USERS_KEYS',
  GLADYS_GATEWAY_GOOGLE_HOME_USER_IS_CONNECTED_WITH_GATEWAY:
    'GLADYS_GATEWAY_GOOGLE_HOME_USER_IS_CONNECTED_WITH_GATEWAY',
  GLADYS_GATEWAY_ALEXA_USER_IS_CONNECTED_WITH_GATEWAY: 'GLADYS_GATEWAY_ALEXA_USER_IS_CONNECTED_WITH_GATEWAY',
  // ISO date of the moment Gladys Plus answered "payment required": while it is
  // set, the plan-gated features (backups, Enedis, AI) stay off locally
  GLADYS_GATEWAY_PAYMENT_REQUIRED_SINCE: 'GLADYS_GATEWAY_PAYMENT_REQUIRED_SINCE',
  // health of the Gladys Plus backups, see lib/gateway/gateway.backupHealth.js:
  // ISO date of the last backup uploaded, ISO date of the first failure of the
  // current streak, text of its last error, ISO date of the last alert sent
  GLADYS_GATEWAY_BACKUP_LAST_SUCCESS_AT: 'GLADYS_GATEWAY_BACKUP_LAST_SUCCESS_AT',
  GLADYS_GATEWAY_BACKUP_FAILING_SINCE: 'GLADYS_GATEWAY_BACKUP_FAILING_SINCE',
  GLADYS_GATEWAY_BACKUP_LAST_ERROR: 'GLADYS_GATEWAY_BACKUP_LAST_ERROR',
  GLADYS_GATEWAY_BACKUP_ALERT_SENT_AT: 'GLADYS_GATEWAY_BACKUP_ALERT_SENT_AT',
  TIMEZONE: 'TIMEZONE',
  TTS_ACTIVE_PROVIDER: 'TTS_ACTIVE_PROVIDER',
  DEVICE_BATTERY_LEVEL_WARNING_THRESHOLD: 'DEVICE_BATTERY_LEVEL_WARNING_THRESHOLD',
  DEVICE_BATTERY_LEVEL_WARNING_ENABLED: 'DEVICE_BATTERY_LEVEL_WARNING_ENABLED',
  AI_WEEKLY_DIGEST_ENABLED: 'AI_WEEKLY_DIGEST_ENABLED',
  AI_WEEKLY_DIGEST_DAY: 'AI_WEEKLY_DIGEST_DAY',
  AI_WEEKLY_DIGEST_HOUR: 'AI_WEEKLY_DIGEST_HOUR',
  // channel of the system messages sent to the admins (upgrade, backup,
  // batteries…): the `service` option of message.sendToUser — empty or absent
  // means every channel, MESSAGE_GLADYS_ONLY_SERVICE no channel at all
  SYSTEM_MESSAGE_SERVICE: 'SYSTEM_MESSAGE_SERVICE',
  DUCKDB_MIGRATED: 'DUCKDB_MIGRATED',
  DUCKDB_ORPHANED_STATES_PURGED: 'DUCKDB_ORPHANED_STATES_PURGED',
  GLADYS_VERSION: 'GLADYS_VERSION',
  MDNS_HOSTNAME: 'MDNS_HOSTNAME',
  AI_PROVIDER: 'AI_PROVIDER',
};

const MDNS = {
  DEFAULT_HOSTNAME: 'gladysassistant',
  // a DNS label: lowercase letters, digits and hyphens, 63 characters max,
  // and it can neither start nor end with a hyphen
  HOSTNAME_REGEX: /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/,
};

/**
 * @description Normalize the mDNS hostname configured by the user.
 * @param {string} rawValue - The raw hostname, as typed by the user.
 * @returns {string|null} The normalized hostname, without the ".local" suffix, or null if invalid.
 * @example
 * normalizeMdnsHostname('Gladys-Garage.local'); // 'gladys-garage'
 */
function normalizeMdnsHostname(rawValue) {
  if (typeof rawValue !== 'string') {
    return null;
  }
  let hostname = rawValue.trim().toLowerCase();
  if (hostname.endsWith('.local')) {
    hostname = hostname.slice(0, -'.local'.length);
  }
  if (!MDNS.HOSTNAME_REGEX.test(hostname)) {
    return null;
  }
  return hostname;
}

const EVENTS = {
  ALARM: {
    ARM: 'alarm.arm',
    ARMING: 'alarm.arming',
    DISARM: 'alarm.disarm',
    PARTIAL_ARM: 'alarm.partial-arm',
    PANIC: 'alarm.panic',
    TOO_MANY_CODES_TESTS: 'alarm.too-many-codes-tests',
  },
  CALENDAR: {
    EVENT_IS_COMING: 'calendar.event-is-coming',
    CHECK_IF_EVENT_IS_COMING: 'calendar.check-if-event-is-coming',
  },
  DEVICE: {
    NEW: 'device.new',
    CREATE: 'device.create',
    UPDATE: 'device.update',
    DELETE: 'device.delete',
    ADD_FEATURE: 'device.add-feature',
    ADD_PARAM: 'device.add-param',
    NEW_STATE: 'device.new-state',
    PURGE_STATES: 'device.purge-states',
    CALCULATE_HOURLY_AGGREGATE: 'device.calculate-hourly-aggregate',
    PURGE_STATES_SINGLE_FEATURE: 'device.purge-states-single-feature',
    CHECK_BATTERIES: 'device.check-batteries',
    MIGRATE_FROM_SQLITE_TO_DUCKDB: 'device.migrate-from-sqlite-to-duckdb',
    PURGE_ALL_SQLITE_STATES: 'device.purge-all-sqlite-states',
    PURGE_ORPHANED_DUCKDB_STATES: 'device.purge-orphaned-duckdb-states',
  },
  GATEWAY: {
    CREATE_BACKUP: 'gateway.create-backup',
    CHECK_IF_BACKUP_NEEDED: 'gateway.check-if-backup-needed',
    RESTORE_BACKUP: 'gateway.restore-backup',
    NEW_MESSAGE_API_CALL: 'gateway.new-message-api-call',
    NEW_MESSAGE_OWNTRACKS_LOCATION: 'gateway.new-message-owntracks-location',
    NEW_MESSAGE_EXTERNAL_INTEGRATION_WEBHOOK: 'gateway.new-message-external-integration-webhook',
    LINK_STATUS_CHANGED: 'gateway.link-status-changed',
    USER_KEYS_CHANGED: 'gateway.user-keys-changed',
    SEND_WEEKLY_DIGEST: 'gateway.send-weekly-digest',
    SUBSCRIPTION_STATUS_CHANGED: 'gateway.subscription-status-changed',
  },
  USER_SLEEP: {
    TIME_TO_WAKE_UP: 'user.time-to-wake-up',
    CANCELED_WAKE_UP: 'user.canceled-wake-up',
    WOKE_UP: 'user.woke-up',
    FELL_ASLEEP: 'user.fell-asleep',
    CANCELED_SLEEP: 'user.canceled_sleep',
    TIME_TO_SLEEP: 'user.time-to-sleep',
  },
  USER_PRESENCE: {
    LEFT_HOME: 'user.left-home',
    BACK_HOME: 'user.back-home',
    SEEN_AT_HOME: 'user.seen-at-home',
  },
  USER_WORK: {
    TIME_TO_GO_TO_WORK: 'user.time-to-go-to-work',
    CANCELED_GOING_TO_WORK: 'user.canceled-going-to-work',
    ARRIVED_AT_WORK: 'user.arrived-at-work',
    TIME_TO_LEAVE_WORK: 'user.time-to-leave-work',
    CANCELED_LEAVING_WORK: 'user.canceled-leaving-work',
  },
  HOUSE_ALARM: {
    ATTEMPTED_TO_ARM: 'house.attempted-to-arm',
    ARMED: 'house.armed',
    FAILED_TO_ARM: 'house.failed-to-arm',
    ATTEMPTED_TO_DISARM: 'house.attempted-to-disarm',
    FAILED_TO_DISARM: 'house.failed-to-disarm',
    TRIGGERED: 'house.triggered',
    TRIGGERED_STOPPED: 'house.triggered-stopped',
    DISARMED: 'house.disarmed',
  },
  SUN: {
    SUNSET: 'sun.sunset',
    SUNRISE: 'sun.sunrise',
  },
  SCENE: {
    TRIGGERED: 'scene.triggered',
    SUCCEEDED: 'scene.succeeded',
    FAILED: 'scene.failed',
  },
  ACTION: {
    TRIGGERED: 'action.triggered',
  },
  LIGHT: {
    TURNED_ON: 'light.turned-on',
    TURNED_OFF: 'light.turned-off',
    BRIGHTNESS_CHANGED: 'light.brightness-changed',
    HUE_CHANGED: 'light.hue-changed',
    SATURATION_CHANGED: 'light.saturation-changed',
  },
  TIME: {
    CHANGED: 'time.changed',
    SUNRISE: 'time.sunrise',
    SUNSET: 'time.sunset',
  },
  TRIGGERS: {
    CHECK: 'trigger.check',
  },
  TEMPERATURE_SENSOR: {
    TEMPERATURE_CHANGED: 'temperature.changed',
  },
  HUMIDITY_SENSOR: {
    HUMIDITY_CHANGED: 'humidity.changed',
  },
  SCHEDULED_SCENE: {
    ENABLED: 'scheduled-scene.enabled',
    DISABLED: 'scheduled-scene.disabled',
    TRIGGERED: 'scheduled-scene.triggered',
  },
  MESSAGE: {
    NEW: 'message.new',
    NEW_FOR_OPEN_AI: 'message.new-for-open-ai',
    PURGE_OLD_MESSAGES: 'message.purge-old-messages',
  },
  SYSTEM: {
    UPGRADE_CONTAINERS: 'system.upgrade-containers',
    CHECK_UPGRADE: 'system.check-upgrade',
    TIMEZONE_CHANGED: 'system.timezone-changed',
    MDNS_HOSTNAME_CHANGED: 'system.mdns-hostname-changed',
    VACUUM: 'system.vacuum',
    START: 'system.start',
    WATCHTOWER_LOG: 'system.watchtower-log',
  },
  WEBSOCKET: {
    SEND: 'websocket.send',
    SEND_ALL: 'websocket.send-all',
  },
  HOUSE: {
    CREATED: 'house.created',
    UPDATED: 'house.updated',
    DELETED: 'house.deleted',
    EMPTY: 'house.empty',
    NO_LONGER_EMPTY: 'house.no-longer-empty',
  },
  USER: {
    NEW_LOCATION: 'user.new-location',
  },
  AREA: {
    USER_ENTERED: 'area.user-entered',
    USER_LEFT: 'area.user-left',
  },
  JOB: {
    PURGE_OLD_JOBS: 'job.purge-old-jobs',
  },
  MQTT: {
    RECEIVED: 'mqtt.received',
  },
  WEATHER: {
    CHECK_ALERTS: 'weather.check-alerts',
    ALERT_RAISED: 'weather.alert-raised',
    ALERT_ENDED: 'weather.alert-ended',
  },
  ENERGY_CONTRACT: {
    // asks the energy-monitoring service to recompute the costs of some meters
    // from a date (contract or calendar change), see docs/specs/energy-contracts.md 7.4
    RECALCULATE: 'energy-contract.recalculate',
    // scene trigger: the current unit price of the active contract changed
    PRICE_CHANGED: 'energy-contract.price-changed',
  },
  EXTERNAL_INTEGRATION: {
    STATUS_CHANGED: 'external-integration.status-changed',
    DISCOVERED_DEVICES_UPDATED: 'external-integration.discovered-devices-updated',
    CONNECTION_STATUS_UPDATED: 'external-integration.connection-status-updated',
    DEVICE_TRANSPORT_UPDATED: 'external-integration.device-transport-updated',
    CLEAN_IMAGES: 'external-integration.clean-images',
    // scene trigger declared by an external integration (scene_triggers of
    // the manifest): the integration selector and the declared key travel
    // as fields, one generic type for every integration
    SCENE_EVENT: 'external-integration.scene-event',
  },
};

const LIFE_EVENTS = {
  USER_SLEEP: EVENTS.USER_SLEEP,
  USER_PRESENCE: EVENTS.USER_PRESENCE,
  USER_WORK: EVENTS.WORK,
};

const STATES = {
  USER_SLEEP: {
    ASLEEP: 'user.asleep',
    NEED_TO_WAKE_UP: 'user.need-to-wake-up',
    AWAKE: 'user.awake',
    NEED_TO_SLEEP: 'user.need-to-sleep',
  },
  USER_PRESENCE: {
    AT_HOME: 'user.at-home',
    OUT: 'user.out',
  },
  USER_WORK: {
    NOT_AT_WORK: 'user.not-at-work',
    NEED_TO_GO_TO_WORK: 'user.need-to-go-to-work',
    AT_WORK: 'user.at-work',
    NEED_TO_LEAVE_WORK: 'user.need-to-leave-work',
  },
  HOUSE_ALARM: {
    DISARMED: 'house.alarm.disarmed',
    TRYING_TO_ARM: 'house.alarm.trying-to-arm',
    ARMED: 'house.alarm.armed',
    TRYING_TO_DISARM: 'house.alarm.trying-to-disarm',
    TRIGGERED: 'house.alarm.triggered',
  },
};

const CONDITIONS = {
  USER_SLEEP: {
    IS_ASLEEP: 'user.is-asleep',
    IS_AWAKE: 'user.is-awake',
    NEED_TO_WAKE_UP: 'user.need-to-wake-up',
    NEEED_TO_SLEEP: 'user.need-to-sleep',
  },
  USER_PRESENCE: {
    IS_AT_HOME: 'user.is-at-home',
    IS_OUT: 'user.is-out',
  },
  USER_WORK: {
    IS_NOT_AT_WORK: 'user.is-not-at-work',
    NEED_TO_GO_TO_WORK: 'user.need-to-go-to-work',
    IS_AT_WORK: 'user.is-at-work',
    NEED_TO_LEAVE_WORK: 'user.need-to-leave-work',
  },
  HOUSE_ALARM: {
    IS_DISARMED: 'house.alarm.is-disarmed',
    IS_TRYING_TO_ARM: 'house.alarm.is-trying-to-arm',
    IS_ARMED: 'house.alarm.is-armed',
    IS_TRYING_TO_DISARM: 'house.alarm.is-trying-to-disarm',
    IS_TRIGGERED: 'house.alarm.is-triggered',
  },
};

// Sub-events of a "time-range" scheduled trigger. The trigger fires at the start and at the
// end of each configured range; `resume` is the extra firing at Gladys startup, when the
// scene asked to be re-evaluated (the scheduled jobs of a range which elapsed while Gladys
// was down are lost, so the scene reconciles the real state with the planned one itself).
const TIME_RANGE_EVENTS = {
  START: 'start',
  END: 'end',
  RESUME: 'resume',
};

// Operators available on a "device.new-state" scene trigger. `changed` is specific to
// triggers: it fires on any state change of the device feature, so no value is configured.
const COMPARISON_OPERATORS = ['=', '!=', '>', '>=', '<', '<='];
const ANY_CHANGE_OPERATOR = 'changed';
const TRIGGER_OPERATORS = [...COMPARISON_OPERATORS, ANY_CHANGE_OPERATOR];

const ACTIONS = {
  AI: {
    ASK: 'ai.ask',
  },
  ALARM: {
    CHECK_ALARM_MODE: 'alarm.check-alarm-mode',
    SET_ALARM_MODE: 'alarm.set-alarm-mode',
  },
  CALENDAR: {
    IS_EVENT_RUNNING: 'calendar.is-event-running',
    GET_EVENTS: 'calendar.get-events',
  },
  DEVICE: {
    SET_VALUE: 'device.set-value',
    GET_VALUE: 'device.get-value',
  },
  LIGHT: {
    TURN_ON: 'light.turn-on',
    TURN_OFF: 'light.turn-off',
    TOGGLE: 'light.toggle',
    BLINK: 'light.blink',
  },
  SWITCH: {
    TURN_ON: 'switch.turn-on',
    TURN_OFF: 'switch.turn-off',
    TOGGLE: 'switch.toggle',
  },
  TIME: {
    DELAY: 'delay',
    GET_DATE: 'time.get-date',
  },
  SCENE: {
    START: 'scene.start',
  },
  MESSAGE: {
    SEND: 'message.send',
    SEND_CAMERA: 'message.send-camera',
  },
  CONDITION: {
    ONLY_CONTINUE_IF: 'condition.only-continue-if',
    CHECK_TIME: 'condition.check-time',
    IF_THEN_ELSE: 'condition.if-then-else',
    WHILE: 'condition.while',
    IN_TIME_RANGE: 'condition.in-time-range',
  },
  USER: {
    SET_SEEN_AT_HOME: 'user.set-seen-at-home',
    SET_OUT_OF_HOME: 'user.set-out-of-home',
    CHECK_PRESENCE: 'user.check-presence',
  },
  HOUSE: {
    IS_EMPTY: 'house.is-empty',
    IS_NOT_EMPTY: 'house.is-not-empty',
  },
  HTTP: {
    REQUEST: 'http.request',
  },
  ECOWATT: {
    CONDITION: 'ecowatt.condition',
  },
  EDF_TEMPO: {
    CONDITION: 'edf-tempo.condition',
  },
  ENERGY_CONTRACT: {
    // condition: the current unit price of a contract compared with a threshold
    CURRENT_PRICE: 'energy-contract.current-price',
  },
  MQTT: {
    SEND: 'mqtt.send',
  },
  ZIGBEE2MQTT: {
    SEND: 'zigbee2mqtt.send',
  },
  MUSIC: {
    PLAY_NOTIFICATION: 'music.play-notification',
    // start a MediaItem (id + type from the integration's catalog) on a player
    PLAY_MEDIA: 'music.play-media',
  },
  SMS: {
    SEND: 'sms.send',
  },
  THERMOSTAT: {
    // make thermostats follow another weekly schedule (school term, holidays...)
    SET_SCHEDULE: 'thermostat.set-schedule',
  },
  EXTERNAL_INTEGRATION: {
    // scene action declared by an external integration (scene_actions of
    // the manifest), relayed to its container over WebSocket
    SCENE_ACTION: 'external-integration.scene-action',
  },
  VARIABLE: {
    SET: 'variable.set',
  },
};

// List of actions that can be used as conditions
const CONDITION_ACTIONS = [
  ACTIONS.CONDITION.CHECK_TIME,
  ACTIONS.CONDITION.ONLY_CONTINUE_IF,
  ACTIONS.EDF_TEMPO.CONDITION,
  ACTIONS.ALARM.CHECK_ALARM_MODE,
  ACTIONS.CALENDAR.IS_EVENT_RUNNING,
  ACTIONS.CALENDAR.GET_EVENTS,
  ACTIONS.ECOWATT.CONDITION,
  ACTIONS.ENERGY_CONTRACT.CURRENT_PRICE,
  ACTIONS.HOUSE.IS_EMPTY,
  ACTIONS.HOUSE.IS_NOT_EMPTY,
  ACTIONS.CONDITION.IN_TIME_RANGE,
];

const INTENTS = {
  LIGHT: {
    TURN_ON: 'intent.light.turn-on',
    TURN_OFF: 'intent.light.turn-off',
  },
  TEMPERATURE_SENSOR: {
    GET_IN_ROOM: 'intent.temperature-sensor.get-in-room',
  },
  HUMIDITY_SENSOR: {
    GET_IN_ROOM: 'intent.humidity-sensor.get-in-room',
  },
  WEATHER: {
    GET: 'intent.weather.get',
    TOMORROW: 'intent.weather.tomorrow',
    AFTER_TOMORROW: 'intent.weather.after-tomorrow',
    DAY: 'intent.weather.day',
  },
  CAMERA: {
    GET_IMAGE: 'intent.camera.get-image',
  },
  SCENE: {
    START: 'intent.scene.start',
  },
  SWITCH: {
    TURN_ON: 'intent.switch.turn-on',
    TURN_OFF: 'intent.switch.turn-off',
  },
};

const DEVICE_FEATURE_CATEGORIES = {
  CHILD_LOCK: 'child-lock',
  AIRQUALITY_SENSOR: 'airquality-sensor',
  AIR_CONDITIONING: 'air-conditioning',
  ANGLE_SENSOR: 'angle-sensor',
  BATTERY: 'battery',
  BATTERY_LOW: 'battery-low',
  BATTERY_STORAGE: 'battery-storage',
  BUTTON: 'button',
  CAMERA: 'camera',
  CHARGING_STATION: 'charging-station',
  CUBE: 'cube',
  CURRENCY: 'currency',
  CO_SENSOR: 'co-sensor',
  CO2_SENSOR: 'co2-sensor',
  COUNTER_SENSOR: 'counter-sensor',
  CURTAIN: 'curtain',
  DATA: 'data',
  DATARATE: 'datarate',
  DEVICE_TEMPERATURE_SENSOR: 'device-temperature-sensor',
  DISTANCE_SENSOR: 'distance-sensor',
  DOORBELL: 'doorbell',
  DURATION: 'duration',
  ELECTRICAL_VEHICLE_BATTERY: 'electrical-vehicle-battery',
  ELECTRICAL_VEHICLE_CHARGE: 'electrical-vehicle-charge',
  ELECTRICAL_VEHICLE_DRIVE: 'electrical-vehicle-drive',
  ELECTRICAL_VEHICLE_CONSUMPTION: 'electrical-vehicle-consumption',
  ELECTRICAL_VEHICLE_STATE: 'electrical-vehicle-state',
  ELECTRICAL_VEHICLE_CLIMATE: 'electrical-vehicle-climate',
  ELECTRICAL_VEHICLE_COMMAND: 'electrical-vehicle-command',
  ENERGY_SENSOR: 'energy-sensor',
  ENERGY_PRODUCTION_SENSOR: 'energy-production-sensor',
  FAN: 'fan',
  // Volumetric flow rate of a fluid measured by a standalone sensor: a pipe flow meter, a pump, or
  // a river hydrometry station (Hub'Eau, Vigicrues...). Mirrors the Matter Flow Sensor device type
  // (Flow Measurement cluster 0x0404) and the Zigbee Flow Measurement cluster. `water-valve` / `flow`
  // pre-dates it and holds the same quantity: a known legacy exception
  // (docs/specs/device-feature-categories.md), kept for existing devices, never a precedent for a new
  // mapping. The volume that went through (an index) is not a flow: it goes to `volume-sensor`.
  FLOW_SENSOR: 'flow-sensor',
  // Carbon content of the electricity DELIVERED BY THE GRID of a zone, as published by a grid data
  // provider (national TSO, Electricity Maps, WattTime...) or broadcast in the premises by a device
  // implementing the Matter Electrical Grid Conditions cluster. It describes the electricity, not
  // the appliance: the energy a device imports or exports stays in `grid-sensor`.
  // Behind-the-meter ("local") carbon intensity - the grid mix blended with the local generation -
  // is a different quantity, not published yet because no integration reports it. When one does, it
  // becomes a `local-carbon-intensity` TYPE of this category, never a separate category: Matter
  // carries both in the same struct (GridCarbonIntensity and LocalCarbonIntensity), and the
  // category name mirrors that cluster's own grid-first naming, so adding it renames nothing.
  GRID_CARBON_SENSOR: 'grid-carbon-sensor',
  GRID_SENSOR: 'grid-sensor',
  // Measures of a person's body, one category per quantity whatever the device (smart scale, blood
  // pressure monitor, oximeter, watch, bed sensor...). See docs/specs/health-sensors.md. A person is
  // not a room: none of them feeds a room aggregate. Body and skin temperatures are temperatures and
  // stay in `temperature-sensor` (type `probe`).
  // Body composition, as a scale (with or without bioimpedance) reports it: the body weight and its
  // components. Masses are in kg or lb, `body-fat-percentage` is the share of fat in the body weight
  // (0-100), `body-water` is a mass (kg, lb) or a share of the body weight (%), whichever the device
  // reports. An integration publishes the form its device natively reports; a device reporting both
  // the fat mass and the fat percentage publishes both. Brand scores with no shared scale (visceral
  // fat rating, metabolic age...) are not body composition values and do not belong here.
  BODY_COMPOSITION_SENSOR: 'body-composition-sensor',
  // Arterial blood pressure, in mmHg (non-negative), one feature per value of the reading.
  BLOOD_PRESSURE_SENSOR: 'blood-pressure-sensor',
  // Heart rate (pulse), in beats per minute (non-negative), whatever the device measuring it.
  HEART_RATE_SENSOR: 'heart-rate-sensor',
  // Blood oxygen saturation (SpO2), in % (0-100).
  BLOOD_OXYGEN_SENSOR: 'blood-oxygen-sensor',
  HEATER: 'heater',
  HEPA_FILTER_MONITORING: 'hepa-filter-monitoring',
  HOME_OUTPUT_SENSOR: 'home-output-sensor',
  HUMIDITY_SENSOR: 'humidity-sensor',
  LEAK_SENSOR: 'leak-sensor',
  LIGHT: 'light',
  LIGHT_SENSOR: 'light-sensor',
  LEVEL_SENSOR: 'level-sensor',
  MOTION_SENSOR: 'motion-sensor',
  LOCK: 'lock',
  // Generic consumable/wear-part monitoring (vacuum brushes, dust bags, mop pads, softener resin,
  // detergent...). One feature per component, the feature `name` identifies the component: don't
  // add a new per-component type/category here when the value is just "remaining life in percent".
  // Boundary with neighboring categories: filter life reported through the Matter Resource
  // Monitoring model (HEPA and activated carbon filters) stays in HEPA_FILTER_MONITORING, every
  // other consumable or wear part goes here, so the same quantity is never split across categories.
  // The name `maintenance` is deliberate: it is a user-facing category name in the UI, kept broader
  // and simpler than a Matter-style `consumable-monitoring`. Renaming it later would be breaking.
  MAINTENANCE: 'maintenance',
  MUSIC: 'music',
  NOISE_SENSOR: 'noise-sensor',
  OPENING_SENSOR: 'opening-sensor',
  ORP_SENSOR: 'orp-sensor',
  PH_SENSOR: 'ph-sensor',
  PM25_SENSOR: 'pm25-sensor',
  PM10_SENSOR: 'pm10-sensor',
  FORMALDEHYD_SENSOR: 'formaldehyd-sensor',
  // Gaseous air pollutants, one category per gas, holding the raw mass concentration measured in
  // the air (µg/m³ by default, non-negative). Boundary with the neighbouring air quality
  // categories: an index synthesizing several pollutants goes to `airquality-sensor`, and a
  // protocol-specific severity level (Matter reports these gases as a 0-4 LevelValue, see
  // `no2-matter-index-sensor`) is not a concentration and must not be published here. Whichever
  // form the device natively reports is the one the integration maps, never both for the same
  // measurement.
  NO2_SENSOR: 'no2-sensor',
  O3_SENSOR: 'o3-sensor',
  SO2_SENSOR: 'so2-sensor',
  PRECIPITATION_SENSOR: 'precipitation-sensor',
  PRESENCE_SENSOR: 'presence-sensor',
  PRESSURE_SENSOR: 'pressure-sensor',
  RAIN_SENSOR: 'rain-sensor',
  RISK: 'risk',
  SHUTTER: 'shutter',
  SIGNAL: 'signal',
  SIREN: 'siren',
  SISMIC_SENSOR: 'sismic-sensor',
  SMOKE_SENSOR: 'smoke-sensor',
  SOIL_MOISTURE_SENSOR: 'soil-moisture-sensor',
  SURFACE: 'surface',
  SWITCH: 'switch',
  SPEED_SENSOR: 'speed-sensor',
  TAMPER: 'tamper',
  TELEINFORMATION: 'teleinformation',
  TELEVISION: 'television',
  TEMPERATURE_SENSOR: 'temperature-sensor',
  THERMOSTAT: 'thermostat',
  UNKNOWN: 'unknown',
  UV_SENSOR: 'uv-sensor',
  VIBRATION_SENSOR: 'vibration-sensor',
  VOC_SENSOR: 'voc-sensor',
  VOC_INDEX_SENSOR: 'voc-index-sensor',
  VOC_MATTER_INDEX_SENSOR: 'voc-matter-index-sensor',
  NO2_MATTER_INDEX_SENSOR: 'no2-matter-index-sensor',
  VOLUME_SENSOR: 'volume-sensor',
  VACUUM_CLEANER: 'vacuum-cleaner',
  TEXT: 'text',
  INPUT: 'input',
  WATER_HEATER: 'water-heater',
  WATER_VALVE: 'water-valve',
};

const DEVICE_FEATURE_TYPES = {
  LIGHT: {
    BINARY: 'binary',
    BRIGHTNESS: 'brightness',
    HUE: 'hue',
    SATURATION: 'saturation',
    COLOR: 'color',
    TEMPERATURE: 'temperature',
    POWER: 'power',
    EFFECT_MODE: 'effect-mode',
    EFFECT_SPEED: 'effect-speed',
  },
  SENSOR: {
    DECIMAL: 'decimal',
    INTEGER: 'integer',
    BINARY: 'binary',
    PUSH: 'push',
    UNKNOWN: 'unknown',
  },
  TEMPERATURE_SENSOR: {
    MIN: 'min',
    MAX: 'max',
    AVERAGE: 'average',
    // Temperature read by an external probe wired to the device (fridge, tank, outdoor
    // probe...), as opposed to `decimal`, the ambient temperature at the device itself.
    // Kept out of the room average on purpose: see temperature-sensor.getTemperatureInRoom.
    PROBE: 'probe',
  },
  SWITCH: {
    BINARY: 'binary',
    POWER: 'power',
    ENERGY: 'energy',
    VOLTAGE: 'voltage',
    CURRENT: 'current',
    BURGLAR: 'burglar',
    DIMMER: 'dimmer',
    TARGET_CURRENT: 'target-current',
  },
  LOCK: {
    BINARY: 'binary',
    INTEGER: 'integer',
    STATE: 'state',
  },
  CAMERA: {
    IMAGE: 'image',
    // ENABLED (spec docs/specs/camera-enable-disable.md): binary read/write gate telling Gladys
    // whether it may use this camera. 1 = enabled (default), 0 = disabled: Gladys stops polling
    // the camera, refuses to start a live stream and stops serving its image (dashboard, chat,
    // scenes) — a "private mode" that does not delete the camera. A camera without this feature
    // is always considered enabled, so cameras created before it existed keep working.
    // Boundary: this is a Gladys-side gate, not the camera's power supply (that stays a `switch`
    // feature on the plug feeding it); integrations able to mute the sensor itself (Matter soft
    // privacy mode, vendor "privacy mode" APIs) map their control onto this feature.
    ENABLED: 'enabled',
    // PTZ control (spec docs/specs/camera-ptz-control.md). MOVE: one command feature for all
    // movements, values from CAMERA_MOVE, per-camera subset declared via supported_options.
    // PRESET: recall a saved position; the labeled list lives in supported_options, the value
    // sent is the option's integer (the integration maps it to its protocol token).
    // *_POSITION: optional absolute position, numeric read/write, bounds declared by the
    // integration via min/max (units are integration-defined: normalized ONVIF space, degrees...).
    MOVE: 'move',
    PRESET: 'preset',
    PAN_POSITION: 'pan-position',
    TILT_POSITION: 'tilt-position',
    ZOOM_POSITION: 'zoom-position',
  },
  CHARGING_STATION: {
    CONNECTOR_STATUS: 'connector-status',
    CHARGING_STATE: 'charging-state',
  },
  DOORBELL: {
    RING: 'ring',
  },
  SIREN: {
    BINARY: 'binary',
    LMH_VOLUME: 'lmh_volume',
    MELODY: 'melody',
    TEST_IN_PROGRESS: 'test-in-progress', // Alarm testing status (binary - sensor)
    ALARM_MODE: 'alarm-mode', // Effect played when the siren is triggered (SIREN_MODE - command)
    ALARM_STATE: 'alarm-state', // Effect the siren is currently playing (SIREN_MODE - sensor)
  },
  CHILD_LOCK: {
    BINARY: 'binary',
  },
  CUBE: {
    MODE: 'mode',
    ROTATION: 'rotation',
  },
  BATTERY: {
    INTEGER: 'integer',
    // Whether the device battery is currently being recharged (binary - sensor). Intrinsic to the
    // battery of the device itself: a charging station's session state belongs to
    // CHARGING_STATION.CHARGING_STATE, and the charge level stays on BATTERY.INTEGER.
    CHARGING: 'charging',
  },
  BATTERY_LOW: {
    BINARY: 'binary',
  },
  VIBRATION_SENSOR: {
    BINARY: 'binary',
    STATUS: 'status',
    TILT_ANGLE: 'tilt-angle',
    ACCELERATION_X: 'acceleration-x',
    ACCELERATION_Y: 'acceleration-y',
    ACCELERATION_Z: 'acceleration-z',
    ANGLE_X: 'angle-x',
    ANGLE_Y: 'angle-y',
    ANGLE_Z: 'angle-z',
    BED_ACTIVITY: 'bed-activity',
  },
  BUTTON: {
    CLICK: 'click',
    PUSH: 'push',
  },
  SIGNAL: {
    QUALITY: 'integer',
  },
  AIR_CONDITIONING: {
    BINARY: 'binary',
    MODE: 'mode',
    TARGET_TEMPERATURE: 'target-temperature',
    FAN_SPEED: 'fan-speed',
    SWING_HORIZONTAL: 'swing-horizontal',
    SWING_VERTICAL: 'swing-vertical',
  },
  FAN: {
    MODE: 'mode',
    PERCENT: 'percent',
    SPEED: 'speed',
    AIRFLOW_DIRECTION: 'airflow-direction',
    ROCK_SETTING: 'rock-setting',
    WIND_SETTING: 'wind-setting',
  },
  // Value convention: a flow is >= 0, like the Matter MeasuredValue (unsigned). Matter and Zigbee
  // report it in m³/h; river flows are published in m³/s.
  FLOW_SENSOR: {
    DECIMAL: 'decimal',
  },
  BODY_COMPOSITION_SENSOR: {
    WEIGHT: 'weight', // body weight, kg or lb (decimal - sensor)
    FAT_MASS: 'fat-mass', // kg or lb (decimal - sensor)
    FAT_FREE_MASS: 'fat-free-mass', // kg or lb (decimal - sensor)
    MUSCLE_MASS: 'muscle-mass', // kg or lb (decimal - sensor)
    BONE_MASS: 'bone-mass', // kg or lb (decimal - sensor)
    BODY_WATER: 'body-water', // water in the body, kg or lb, or % 0-100 of the body weight (decimal - sensor)
    BODY_FAT_PERCENTAGE: 'body-fat-percentage', // share of fat in the body weight, % 0-100 (decimal - sensor)
  },
  BLOOD_PRESSURE_SENSOR: {
    SYSTOLIC: 'systolic', // mmHg (integer - sensor)
    DIASTOLIC: 'diastolic', // mmHg (integer - sensor)
  },
  HEART_RATE_SENSOR: {
    INTEGER: 'integer', // beats per minute
  },
  BLOOD_OXYGEN_SENSOR: {
    INTEGER: 'integer', // SpO2, % 0-100
  },
  HEATER: {
    PILOT_WIRE_MODE: 'pilot-wire-mode',
  },
  SURFACE: {
    DECIMAL: 'decimal',
  },
  TAMPER: {
    BINARY: 'binary',
  },
  TELEVISION: {
    BINARY: 'binary',
    SOURCE: 'source',
    GUIDE: 'guide',
    MENU: 'menu',
    TOOLS: 'tools',
    INFO: 'info',
    ENTER: 'enter',
    RETURN: 'return',
    EXIT: 'exit',
    LEFT: 'left',
    RIGHT: 'right',
    UP: 'up',
    DOWN: 'down',
    CHANNEL_UP: 'channel-up',
    CHANNEL_DOWN: 'channel-down',
    CHANNEL_PREVIOUS: 'channel-previous',
    CHANNEL: 'channel',
    VOLUME_UP: 'volume-up',
    VOLUME_DOWN: 'volume-down',
    VOLUME_MUTE: 'volume-mute',
    VOLUME: 'volume',
    PLAY: 'play',
    PAUSE: 'pause',
    STOP: 'stop',
    PREVIOUS: 'previous',
    NEXT: 'next',
    REWIND: 'rewind',
    FORWARD: 'forward',
    RECORD: 'record',
  },
  // A music player (capabilities/music.md). The whole category is live: no state history
  // whatever the integration or the user asks (keep_history is forced off at creation).
  MUSIC: {
    VOLUME: 'volume',
    PLAY: 'play',
    PAUSE: 'pause',
    PREVIOUS: 'previous',
    NEXT: 'next',
    // MUSIC_PLAYBACK_STATE; writable on players that accept play/pause/stop as one feature
    PLAYBACK_STATE: 'playback_state',
    PLAY_NOTIFICATION: 'play_notification',
    // String states (last_value_string), ≤ 200 characters, empty when nothing is loaded
    TITLE: 'title',
    ARTIST: 'artist',
    ALBUM: 'album',
    // String state: an image KEY (^[a-z0-9][a-z0-9-]{0,63}$) served by the artwork proxy
    // route of the player's integration — never a URL
    ARTWORK: 'artwork',
    // Seconds; 0 = unknown or live stream
    DURATION: 'duration',
    // Seconds, the position sampled at last_value_changed (the frontend extrapolates);
    // writing seeks
    POSITION: 'position',
    SHUFFLE: 'shuffle',
    // MUSIC_REPEAT_MODE
    REPEAT: 'repeat',
    // Independent from volume: a muted player keeps its level
    MUTE: 'mute',
  },
  ENERGY_SENSOR: {
    BINARY: 'binary',
    POWER: 'power',
    ENERGY: 'energy',
    VOLTAGE: 'voltage',
    CURRENT: 'current',
    INDEX: 'index',
    INDEX_TODAY: 'index-today',
    INDEX_YESTERDAY: 'index-yesterday',
    DAILY_CONSUMPTION: 'daily-consumption',
    DAILY_CONSUMPTION_COST: 'daily-consumption-cost',
    THIRTY_MINUTES_CONSUMPTION: 'thirty-minutes-consumption',
    THIRTY_MINUTES_CONSUMPTION_COST: 'thirty-minutes-consumption-cost',
  },
  ENERGY_PRODUCTION_SENSOR: {
    POWER: 'power', // instantaneous production power, in W (>= 0)
    INDEX: 'index',
    DAILY_PRODUCTION: 'daily-production',
    DAILY_PRODUCTION_REVENUE: 'daily-production-revenue',
    THIRTY_MINUTES_PRODUCTION: 'thirty-minutes-production',
    THIRTY_MINUTES_PRODUCTION_REVENUE: 'thirty-minutes-production-revenue',
  },
  // Carbon content of the grid electricity of a zone. `carbon-intensity` mirrors the Matter
  // Electrical Grid Conditions cluster (0x00A0) GridCarbonIntensity attribute, in grams of CO2
  // equivalent per kWh consumed. The two shares describe the generation mix behind it: Matter has
  // NO equivalent attribute for them (the cluster carries the intensity and a Low/Medium/High
  // level, nothing else), they are a deliberate addition, published alongside the intensity by
  // every grid data provider (Electricity Maps, the UK Carbon Intensity API, RTE eCO2mix...) -
  // the contract is the providers' common denominator, not one provider's API.
  // `carbon-intensity` is the AVERAGE intensity of the electricity consumed in the zone, which is
  // what Matter models. A MARGINAL rate (the emissions of the next kWh, e.g. the WattTime MOER) is
  // a different quantity and must not be published here - mixing the two would make charts and
  // scene thresholds meaningless; a provider exposing both publishes its average here, and a
  // marginal rate gets its own type the day an integration needs it.
  // Matter's GridCarbonLevel (Low/Medium/High) is deliberately left out: it is a banding of the
  // same intensity, which the room badge already colors from the value itself.
  // Value conventions: the intensity is >= 0 (gCO2eq/kWh), both shares are percentages of the
  // consumed electricity (0-100). `carbon-free-percentage` counts every non-fossil source
  // (renewables AND nuclear), `renewable-percentage` only the renewable ones, so renewable is
  // always <= carbon-free. A provider publishing the FOSSIL share reports its complement here,
  // rather than a fourth type holding the same measurement upside down.
  GRID_CARBON_SENSOR: {
    CARBON_INTENSITY: 'carbon-intensity', // gCO2eq per kWh consumed in the zone (>= 0)
    CARBON_FREE_PERCENTAGE: 'carbon-free-percentage', // share of renewables + nuclear, % (0-100)
    RENEWABLE_PERCENTAGE: 'renewable-percentage', // share of renewables only, % (0-100)
  },
  // Exchange with the public grid (the connection point), whatever the
  // measuring device: a plug-in battery's grid port, an EM clamp or a
  // whole-home meter all publish here, so the same physical quantity never
  // splits across categories. (teleinformation stays as-is for Linky legacy.)
  // Import/export are split so core automations can tell direction apart;
  // `power` is the signed single value some devices report instead
  // (import > 0, export < 0). An integration maps whichever form its device
  // NATIVELY reports - never both for the same measurement.
  GRID_SENSOR: {
    INPUT_POWER: 'input-power', // instantaneous power imported from the grid, W (>= 0)
    OUTPUT_POWER: 'output-power', // instantaneous power exported to the grid, W (>= 0)
    POWER: 'power', // signed grid exchange when the device reports a single value (import > 0, export < 0), W
    INPUT_INDEX: 'input-index', // cumulative imported-energy meter index, kWh (>= 0)
    OUTPUT_INDEX: 'output-index', // cumulative exported-energy meter index, kWh (>= 0)
  },
  // The power the device ITSELF delivers to the installation it feeds (e.g. a
  // storage inverter's home output), plus its backup/off-grid output.
  // House consumption measured by an inverter (the "load power" many hybrid
  // inverters report, which can exceed the inverter's own output when the
  // grid tops up) is NOT this category - it goes to energy-sensor.
  HOME_OUTPUT_SENSOR: {
    POWER: 'power', // instantaneous power delivered to the home, W (>= 0)
    INDEX: 'index', // cumulative delivered-energy meter index, kWh (>= 0)
    OFF_GRID_POWER: 'off-grid-power', // instantaneous power on the backup/off-grid output, W (>= 0)
    OFF_GRID_INDEX: 'off-grid-index', // cumulative backup-output energy meter index, kWh (>= 0)
  },
  BATTERY_STORAGE: {
    BATTERY_LEVEL: 'battery-level', // state of charge, % (0..100)
    CHARGE_POWER: 'charge-power', // power INTO the battery, W/kW (>=0)
    DISCHARGE_POWER: 'discharge-power', // power OUT of the battery, W/kW (>=0)
    CHARGE_INDEX: 'charge-index', // cumulative charged-energy meter index, kWh
    DISCHARGE_INDEX: 'discharge-index', // cumulative discharged-energy meter index, kWh
    BATTERY_ENERGY_REMAINING: 'battery-energy-remaining', // currently available stored energy (instantaneous), kWh
  },
  TELEINFORMATION: {
    BINARY: 'binary',
    EAST: 'east',
    EAIT: 'eait',
    EASF01: 'easf01',
    EASF02: 'easf02',
    EASF03: 'easf03',
    EASF04: 'easf04',
    EASF05: 'easf05',
    EASF06: 'easf06',
    EASF07: 'easf07',
    EASF08: 'easf08',
    EASF09: 'easf09',
    EASF10: 'easf10',
    PREF: 'pref',
    PCOUP: 'pcoup',
    VTIC: 'vtic',
    CCASN: 'ccasn',
    CCASN_1: 'ccasn_1',
    UMOY1: 'umoy1',
    UMOY2: 'umoy2',
    UMOY3: 'umoy3',
    ERQ1: 'erq1',
    ERQ2: 'erq2',
    ERQ3: 'erq3',
    ERQ4: 'erq4',
    IRMS1: 'irms1',
    IRMS2: 'irms2',
    IRMS3: 'irms3',
    URMS1: 'urms1',
    URMS2: 'urms2',
    URMS3: 'urms3',
    EASD01: 'easd01',
    EASD02: 'easd02',
    EASD03: 'easd03',
    EASD04: 'easd04',
    NTARF: 'ntarf',
    CCAIN: 'ccain',
    CCAIN_1: 'ccain_1',
    SINSTI: 'sinsti',
    SMAXIN: 'smaxin',
    SMAXIN_1: 'smaxin_1',
    SMAXN: 'smaxn',
    SMAXN1: 'smaxn1',
    SMAXN2: 'smaxn2',
    SMAXN3: 'smaxn3',
    SINSTS: 'sinsts',
    SINSTS1: 'sinsts1',
    SINSTS2: 'sinsts2',
    SINSTS3: 'sinsts3',
    SMAXN_1: 'smaxn_1',
    SMAXN1_1: 'smaxn1_1',
    SMAXN2_1: 'smaxn2_1',
    SMAXN3_1: 'smaxn3_1',
    HHPHC: 'hhphc',
    IMAX: 'imax',
    IMAX1: 'imax1',
    ADPS: 'adps',
    IMAX2: 'imax2',
    IMAX3: 'imax3',
    ADIR1: 'adir1',
    ADIR2: 'adir2',
    ADIR3: 'adir3',
  },
  SPEED_SENSOR: {
    DECIMAL: 'decimal',
    INTEGER: 'integer',
  },
  UV_SENSOR: {
    INTEGER: 'integer',
  },
  CURRENCY: {
    DECIMAL: 'decimal',
  },
  PRECIPITATION_SENSOR: {
    DECIMAL: 'decimal',
    INTEGER: 'integer',
  },
  VOLUME_SENSOR: {
    DECIMAL: 'decimal',
    INTEGER: 'integer',
  },
  DURATION: {
    DECIMAL: 'decimal',
    INTEGER: 'integer',
  },
  VOC_SENSOR: {
    DECIMAL: 'decimal',
  },
  VOC_INDEX_SENSOR: {
    INTEGER: 'integer',
  },
  SHUTTER: {
    STATE: 'state',
    POSITION: 'position',
  },
  CURTAIN: {
    STATE: 'state',
    POSITION: 'position',
  },
  DATA: {
    SIZE: 'size',
  },
  DATARATE: {
    RATE: 'rate',
  },
  UNKNOWN: {
    UNKNOWN: 'unknown',
  },
  THERMOSTAT: {
    TARGET_TEMPERATURE: 'target-temperature',
    MODE: 'mode', // what the machine does, THERMOSTAT_MODE (command)
    OPERATING_STATE: 'operating-state',
    PRESET: 'preset', // which temperature to aim for, THERMOSTAT_PRESET (command)
    ACTIVE_PRESET: 'active-preset', // the preset in force, THERMOSTAT_ACTIVE_PRESET (read only)
  },
  AIRQUALITY_SENSOR: {
    AQI: 'aqi',
  },
  PH_SENSOR: {
    DECIMAL: 'decimal',
  },
  ORP_SENSOR: {
    DECIMAL: 'decimal',
  },
  TEXT: {
    TEXT: 'text',
    // A choice among string values the integration discovers on the appliance itself
    // (installed TV apps, HDMI sources, vacuum rooms, native scenes...): the choices are
    // declared per-device through supported_options ({ value, label }) and are NOT part of
    // the taxonomy. The state is the selected option's value, stored as a string
    // (last_value_string, no history). Enum-like capabilities standards cover (AC modes,
    // fan speeds...) keep their own category/type with integer values: this type is only
    // for lists no generic value set can describe.
    SELECT: 'select',
  },
  RISK: {
    INTEGER: 'integer',
  },
  INPUT: {
    BINARY: 'binary',
  },
  LEVEL_SENSOR: {
    // Types used by the Tuya ME201WZ in Zigbee2mqtt
    LIQUID_STATE: 'liquid-state',
    LIQUID_LEVEL_PERCENT: 'liquid-level-percent',
    LIQUID_DEPTH: 'liquid-depth',
  },
  // Smoke detectors. The detection itself stays on the generic sensor types the category
  // has always used (`binary` for "smoke detected", `decimal` for the measured smoke level):
  // this group only holds what is specific to a smoke chamber. Boundary with neighboring
  // categories: a detector's battery, temperature or tamper contact are features of their own
  // categories on the same device, and its siren is a `siren` feature.
  SMOKE_SENSOR: {
    // Dirt accumulated in the sensing chamber, CONTAMINATION_STATE (integer - sensor), named
    // after Matter's ContaminationState attribute. A contaminated detector is blinded: the
    // state tells the user to clean or replace it.
    CONTAMINATION_STATE: 'contamination-state',
    // The detector's own siren is silenced, 1 when muted, 0 when it can ring (binary - sensor).
    // Boundary with the siren category: this is the detector muting itself (a user pressing its
    // button, an alarm hushed after a false trigger), not a siren Gladys drives.
    MUTED: 'muted',
    // Silence the detector's siren for as long as it allows, 1 to hush, 0 to let it ring again
    // (binary - command). It is the command counterpart of `muted`, which reports the result,
    // and stays in this category on purpose: hushing an alarm is not a generic switch, and
    // must not be reachable through "turn everything off" in a voice assistant or a scene.
    TEMPORARY_MUTE: 'temporary-mute',
  },
  // Domestic hot water appliances: electric storage tanks, heat-pump water heaters,
  // gas-fired water heaters. Scope is limited to producing and storing hot water.
  // Boundary with neighboring categories: the water temperature measured in the tank
  // is a temperature-sensor/decimal feature, electrical consumption is energy-sensor,
  // and room heating stays in heater/thermostat — a water heater device carries those
  // features alongside its water-heater ones.
  // Value conventions: all commands are non-negative integers; `mode` is an index into
  // WATER_HEATER_MODE, `binary`/`heating`/`boost` are 0/1. Boosting exists both as a
  // mode value and as the `boost` command: an integration maps whichever form its
  // appliance natively reports, never both for the same function.
  WATER_HEATER: {
    BINARY: 'binary', // appliance on/off (command)
    MODE: 'mode', // operating mode, WATER_HEATER_MODE (command)
    TARGET_TEMPERATURE: 'target-temperature', // hot water setpoint (command)
    REMAINING_HOT_WATER: 'remaining-hot-water', // hot water available, % or litres V40 (sensor)
    HEATING: 'heating', // actively heating water or not (sensor)
    BOOST: 'boost', // forced heating on/off (command)
  },
  WATER_VALVE: {
    // Types used by the SONOFF SWV in Zigbee2mqtt
    CURRENT_DEVICE_STATUS: 'current-device-status',
    FLOW: 'flow',
    AUTO_CLOSE_WHEN_WATER_SHORTAGE: 'auto-close-when-water-shortage',
    VALVE_WORK_STATE: 'valve-work-state',
    REAL_TIME_IRRIGATION_DURATION: 'real-time-irrigation-duration',
    REAL_TIME_IRRIGATION_VOLUME: 'real-time-irrigation-volume',
    DAILY_IRRIGATION_VOLUME: 'daily-irrigation-volume',
  },
  ELECTRICAL_VEHICLE_BATTERY: {
    // Features related to the battery state and metrics of the vehicle
    BATTERY_ENERGY_REMAINING: 'battery-energy-remaining', // Remaining energy in the battery in kWh (integer - sensor)
    BATTERY_LEVEL: 'battery-level', // Battery state of charge in percent (integer - sensor)
    BATTERY_POWER: 'battery-power', // Instantaneous battery power in W (integer - sensor)
    BATTERY_RANGE_ESTIMATE: 'battery-range-estimate', // Estimated remaining range in km or miles (integer - sensor)
    BATTERY_TEMPERATURE: 'battery-temperature', // Battery temperature in °C (integer - sensor)
    BATTERY_VOLTAGE: 'battery-voltage', // Battery voltage in V (integer - sensor)
  },
  ELECTRICAL_VEHICLE_CHARGE: {
    // Features related to the charging process and charge control
    CHARGE_CURRENT: 'charge-current', // Current delivered during charging in A (integer - sensor)
    CHARGE_ENERGY_ADDED_TOTAL: 'charge-energy-added-total', // Total energy added during all charge sessions in kWh (integer - sensor)
    CHARGE_ENERGY_CONSUMPTION_TOTAL: 'charge-energy-consumption-total', // Total energy consumed during all charge sessions in kWh (integer - sensor)
    CHARGE_ON: 'charge-on', // Charging state (binary - command with return status)
    CHARGE_POWER: 'charge-power', // Instantaneous charging power in W (integer - sensor)
    CHARGE_VOLTAGE: 'charge-voltage', // Charging voltage in V (integer - sensor)
    LAST_CHARGE_ENERGY_ADDED: 'last-charge-energy-added', // Energy added in the last charge session in kWh (integer - sensor)
    LAST_CHARGE_ENERGY_CONSUMPTION: 'last-charge-energy-consumption', // Energy consumed in the last charge session in kWh (integer - sensor)
    PLUGGED: 'plugged', // Whether the vehicle is plugged in (binary - sensor)
    TARGET_CHARGE_LIMIT: 'target-charge-limit', // Target state of charge limit in percent (integer - command)
    TARGET_CURRENT: 'target-current', // Target charging current in A (integer - command)
  },
  ELECTRICAL_VEHICLE_CLIMATE: {
    // Features related to the vehicle's climate control
    CLIMATE_ON: 'climate-on', // Climate system activation (binary - command with return status)
    INDOOR_TEMPERATURE: 'indoor-temperature', // Cabin temperature in °C (integer - sensor)
    TARGET_TEMPERATURE: 'target-temperature', // Desired cabin temperature in °C (integer - command)
  },
  ELECTRICAL_VEHICLE_COMMAND: {
    // General remote commands for the vehicle
    ALARM: 'alarm', // Enable/Disable alarm (binary - command with return status)
    LOCK: 'lock', // Lock/unlock the vehicle (binary - command with return status)
  },
  ELECTRICAL_VEHICLE_DRIVE: {
    // Features related to driving and trip statistics
    DRIVE_ENERGY_CONSUMPTION_TOTAL: 'drive-energy-consumption-total', // Total energy consumed while all trips in kWh (integer - sensor)
    SPEED: 'speed', // Current speed of the vehicle in km/h or mi/h (integer - sensor)
  },
  ELECTRICAL_VEHICLE_CONSUMPTION: {
    // Features related to energy consumption and efficiency
    ENERGY_CONSUMPTION: 'energy-consumption', // Instantaneous or average energy consumption in Wh/km, Wh/mi, kWh/100km, kWh/100mi (integer - sensor)
    ENERGY_EFFICIENCY: 'energy-efficiency', // Energy efficiency metric in km/kWh or mi/kWh (integer - sensor)
  },
  ELECTRICAL_VEHICLE_STATE: {
    // Features related to the physical state of the vehicle
    DOOR_OPENED: 'door-opened', // Door open state (binary - sensor)
    ODOMETER: 'odometer', // Total distance traveled in km or miles (integer - sensor)
    TIRE_PRESSURE: 'tire-pressure', // Tire pressure in bar (decimal - sensor)
    WINDOW_OPENED: 'window-opened', // Window open state (binary - sensor)
  },
  FILTER_MONITORING: {
    FILTER_LIFE_REMAINING: 'filter-life-remaining', // Remaining life of the HEPA filter in percent (integer - sensor)
  },
  MAINTENANCE: {
    LIFE_REMAINING: 'life-remaining', // Remaining life of a consumable/wear part in percent (integer - sensor)
  },
  VACUUM_CLEANER: {
    STATE: 'state', // Operational state of the vacuum (integer - sensor)
    RUN_MODE: 'run-mode', // Run mode of the vacuum (integer - command)
    CLEAN_MODE: 'clean-mode', // Clean mode of the vacuum (integer - command)
    DOCK: 'dock', // Send vacuum to dock (binary - command)
  },
};

const FAN_SETTING_ENUM_BY_FEATURE_TYPE = {
  [DEVICE_FEATURE_TYPES.FAN.ROCK_SETTING]: FAN_ROCK_SETTING,
  [DEVICE_FEATURE_TYPES.FAN.WIND_SETTING]: FAN_WIND_SETTING,
  [DEVICE_FEATURE_TYPES.FAN.AIRFLOW_DIRECTION]: FAN_AIRFLOW_DIRECTION,
};

/**
 * @description Get valid fan feature option values for a feature type within min/max bounds.
 * @param {string} featureType - Device feature type (e.g. rock-setting).
 * @param {number} min - Minimum value supported by the device.
 * @param {number} max - Maximum value supported by the device.
 * @returns {number[]} List of option values.
 * @example
 * const options = getFanFeatureOptions('rock-setting', 0, 3);
 */
function getFanFeatureOptions(featureType, min, max) {
  const minValue = typeof min === 'number' ? min : 0;
  const maxValue = typeof max === 'number' ? max : minValue;
  const fanEnum = FAN_SETTING_ENUM_BY_FEATURE_TYPE[featureType];

  if (fanEnum) {
    return Object.values(fanEnum).filter((value) => value >= minValue && value <= maxValue);
  }

  const options = [];
  for (let value = minValue; value <= maxValue; value += 1) {
    options.push(value);
  }
  return options;
}

const DEVICE_FEATURE_UNITS = {
  // Temperature units
  CELSIUS: 'celsius',
  FAHRENHEIT: 'fahrenheit',
  KELVIN: 'kelvin',
  // Percentage units
  PERCENT: 'percent',
  // Pressure units
  PASCAL: 'pascal',
  HECTO_PASCAL: 'hPa',
  KILO_PASCAL: 'kPa',
  BAR: 'bar',
  PSI: 'psi',
  MILLIBAR: 'milli-bar',
  // Light units
  LUX: 'lux',
  // Concentration units
  PPM: 'ppm',
  PPB: 'ppb',
  PPT: 'ppt',
  // Power units
  WATT: 'watt',
  KILOWATT: 'kilowatt',
  WATT_HOUR: 'watt-hour',
  KILOWATT_HOUR: 'kilowatt-hour',
  MEGAWATT_HOUR: 'megawatt-hour',
  AMPERE: 'ampere',
  MILLI_AMPERE: 'milliampere',
  MILLI_VOLT: 'millivolt',
  VOLT: 'volt',
  KILOVOLT_AMPERE: 'kilovolt-ampere',
  VOLT_AMPERE: 'volt-ampere',
  VOLT_AMPERE_REACTIVE: 'volt-ampere-reactive',
  WATT_HOUR_PER_KM: 'watt-hour-per-km',
  KILOWATT_HOUR_PER_100_KM: 'kilowatt-hour-per-100-km',
  WATT_HOUR_PER_MILE: 'watt-hour-per-mile',
  KILOWATT_HOUR_PER_100_MILE: 'kilowatt-hour-per-100-mile',
  // Carbon intensity units (grams of CO2 equivalent per kWh, the unit of the Matter
  // Electrical Grid Conditions cluster)
  GRAM_CO2_EQ_PER_KILOWATT_HOUR: 'gram-co2eq-per-kilowatt-hour',
  // Efficiency units
  KM_PER_KILOWATT_HOUR: 'km-per-kilowatt-hour',
  MILE_PER_KILOWATT_HOUR: 'mile-per-kilowatt-hour',
  // Length units
  MM: 'mm',
  CM: 'cm',
  M: 'm',
  KM: 'km',
  INCH: 'inch',
  FEET: 'feet',
  MILE: 'mile',
  // surface units
  SQUARE_CENTIMETER: 'square-centimeter',
  SQUARE_METER: 'square-meter',
  SQUARE_KILOMETER: 'square-kilometer',
  // Degree units
  DEGREE: 'degree',
  // Volume units
  LITER: 'liter',
  MILLILITER: 'milliliter',
  CUBIC_METER: 'cubicmeter',
  // Flow units
  CUBIC_METER_PER_HOUR: 'cubic-meter-per-hour',
  // SI unit of volumetric flow (1 m³/s = 3600 m³/h), the unit of river flows
  CUBIC_METER_PER_SECOND: 'cubic-meter-per-second',
  // Currency units
  EURO: 'euro',
  DOLLAR: 'dollar',
  BITCOIN: 'bitcoin',
  LITECOIN: 'litecoin',
  DOGECOIN: 'dogecoin',
  ETHEREUM: 'ethereum',
  POUND_STERLING: 'pound-sterling',
  // Speed units
  METER_PER_SECOND: 'meter-per-second',
  KILOMETER_PER_HOUR: 'kilometer-per-hour',
  FEET_PER_SECOND: 'feet-per-second',
  MILE_PER_HOUR: 'mile-per-hour',
  // Precipitation units
  MILLIMETER_PER_HOUR: 'millimeter-per-hour',
  MILLIMETER_PER_DAY: 'millimeter-per-day',
  // UV units
  UV_INDEX: 'uv-index',
  // Duration units
  MICROSECONDS: 'microseconds',
  MILLISECONDS: 'milliseconds',
  SECONDS: 'seconds',
  MINUTES: 'minutes',
  HOURS: 'hours',
  DAYS: 'days',
  WEEKS: 'weeks',
  MONTHS: 'months',
  YEARS: 'years',
  // Data units
  BIT: 'bit',
  KILOBIT: 'kilobit',
  MEGABIT: 'megabit',
  GIGABIT: 'gigabit',
  BYTE: 'byte',
  KILOBYTE: 'kilobyte',
  MEGABYTE: 'megabyte',
  GIGABYTE: 'gigabyte',
  TERABYTE: 'terabyte',
  // Data rate units
  BITS_PER_SECOND: 'bits-per-second',
  KILOBITS_PER_SECOND: 'kilobits-per-second',
  MEGABITS_PER_SECOND: 'megabits-per-second',
  GIGABITS_PER_SECOND: 'gigabits-per-second',
  BYTES_PER_SECOND: 'bytes-per-second',
  KILOBYTES_PER_SECOND: 'kilobytes-per-second',
  MEGABYTES_PER_SECOND: 'megabytes-per-second',
  GIGABYTES_PER_SECOND: 'gigabytes-per-second',
  // Airquality Index
  AQI: 'aqi',
  // Water quality
  PH: 'ph',
  // For air quality (pm2.5, pm10, formaldehyd)
  MILLIGRAM_PER_CUBIC_METER: 'milligram-per-cubic-meter',
  MICROGRAM_PER_CUBIC_METER: 'microgram-per-cubic-meter',
  NANOGRAM_PER_CUBIC_METER: 'nanogram-per-cubic-meter',
  PARTICLES_PER_CUBIC_METER: 'particles-per-cubic-meter',
  BECQUEREL_PER_CUBIC_METER: 'becquerel-per-cubic-meter',
  // Noise units
  DECIBEL: 'decibel',
  // Health units
  KILOGRAM: 'kilogram',
  POUND: 'pound',
  MILLIMETER_OF_MERCURY: 'millimeter-of-mercury',
  BEATS_PER_MINUTE: 'beats-per-minute',
};

const WEATHER_UNITS = {
  METRIC: 'metric',
};

const DEVICE_FEATURE_UNITS_BY_CATEGORY = {
  [DEVICE_FEATURE_CATEGORIES.SWITCH]: [
    DEVICE_FEATURE_UNITS.AMPERE,
    DEVICE_FEATURE_UNITS.MILLI_VOLT,
    DEVICE_FEATURE_UNITS.VOLT,
    DEVICE_FEATURE_UNITS.WATT,
    DEVICE_FEATURE_UNITS.KILOWATT,
    DEVICE_FEATURE_UNITS.WATT_HOUR,
    DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
  ],
  [DEVICE_FEATURE_CATEGORIES.BATTERY]: [DEVICE_FEATURE_UNITS.PERCENT],
  [DEVICE_FEATURE_CATEGORIES.CO_SENSOR]: [DEVICE_FEATURE_UNITS.PPM],
  [DEVICE_FEATURE_CATEGORIES.CO2_SENSOR]: [DEVICE_FEATURE_UNITS.PPM],
  [DEVICE_FEATURE_CATEGORIES.DISTANCE_SENSOR]: [
    DEVICE_FEATURE_UNITS.MM,
    DEVICE_FEATURE_UNITS.CM,
    DEVICE_FEATURE_UNITS.M,
    DEVICE_FEATURE_UNITS.KM,
    DEVICE_FEATURE_UNITS.INCH,
    DEVICE_FEATURE_UNITS.FEET,
    DEVICE_FEATURE_UNITS.MILE,
  ],
  [DEVICE_FEATURE_CATEGORIES.LEVEL_SENSOR]: [
    DEVICE_FEATURE_UNITS.MM,
    DEVICE_FEATURE_UNITS.CM,
    DEVICE_FEATURE_UNITS.M,
    DEVICE_FEATURE_UNITS.KM,
    DEVICE_FEATURE_UNITS.INCH,
    DEVICE_FEATURE_UNITS.FEET,
    DEVICE_FEATURE_UNITS.MILE,
    DEVICE_FEATURE_UNITS.PERCENT,
  ],
  [DEVICE_FEATURE_CATEGORIES.HUMIDITY_SENSOR]: [DEVICE_FEATURE_UNITS.PERCENT],
  [DEVICE_FEATURE_CATEGORIES.MAINTENANCE]: [DEVICE_FEATURE_UNITS.PERCENT],
  [DEVICE_FEATURE_CATEGORIES.SOIL_MOISTURE_SENSOR]: [DEVICE_FEATURE_UNITS.PERCENT],
  [DEVICE_FEATURE_CATEGORIES.LIGHT_SENSOR]: [DEVICE_FEATURE_UNITS.LUX],
  [DEVICE_FEATURE_CATEGORIES.PRESSURE_SENSOR]: [
    DEVICE_FEATURE_UNITS.PASCAL,
    DEVICE_FEATURE_UNITS.HECTO_PASCAL,
    DEVICE_FEATURE_UNITS.KILO_PASCAL,
    DEVICE_FEATURE_UNITS.BAR,
    DEVICE_FEATURE_UNITS.PSI,
    DEVICE_FEATURE_UNITS.MILLIBAR,
  ],
  [DEVICE_FEATURE_CATEGORIES.TEMPERATURE_SENSOR]: [
    DEVICE_FEATURE_UNITS.CELSIUS,
    DEVICE_FEATURE_UNITS.FAHRENHEIT,
    DEVICE_FEATURE_UNITS.KELVIN,
  ],
  [DEVICE_FEATURE_CATEGORIES.DEVICE_TEMPERATURE_SENSOR]: [
    DEVICE_FEATURE_UNITS.CELSIUS,
    DEVICE_FEATURE_UNITS.FAHRENHEIT,
  ],
  [DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR]: [
    DEVICE_FEATURE_UNITS.MILLI_AMPERE,
    DEVICE_FEATURE_UNITS.AMPERE,
    DEVICE_FEATURE_UNITS.MILLI_VOLT,
    DEVICE_FEATURE_UNITS.VOLT,
    DEVICE_FEATURE_UNITS.WATT,
    DEVICE_FEATURE_UNITS.KILOWATT,
    DEVICE_FEATURE_UNITS.WATT_HOUR,
    DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
    DEVICE_FEATURE_UNITS.MEGAWATT_HOUR,
    DEVICE_FEATURE_UNITS.KILOVOLT_AMPERE,
    DEVICE_FEATURE_UNITS.VOLT_AMPERE,
    DEVICE_FEATURE_UNITS.VOLT_AMPERE_REACTIVE,
    DEVICE_FEATURE_UNITS.EURO,
    DEVICE_FEATURE_UNITS.DOLLAR,
  ],
  [DEVICE_FEATURE_CATEGORIES.ENERGY_PRODUCTION_SENSOR]: [
    DEVICE_FEATURE_UNITS.WATT,
    DEVICE_FEATURE_UNITS.KILOWATT,
    DEVICE_FEATURE_UNITS.WATT_HOUR,
    DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
    DEVICE_FEATURE_UNITS.EURO,
    DEVICE_FEATURE_UNITS.DOLLAR,
  ],
  [DEVICE_FEATURE_CATEGORIES.FLOW_SENSOR]: [
    DEVICE_FEATURE_UNITS.CUBIC_METER_PER_HOUR,
    DEVICE_FEATURE_UNITS.CUBIC_METER_PER_SECOND,
  ],
  [DEVICE_FEATURE_CATEGORIES.GRID_CARBON_SENSOR]: [
    DEVICE_FEATURE_UNITS.GRAM_CO2_EQ_PER_KILOWATT_HOUR,
    DEVICE_FEATURE_UNITS.PERCENT,
  ],
  [DEVICE_FEATURE_CATEGORIES.GRID_SENSOR]: [
    DEVICE_FEATURE_UNITS.WATT,
    DEVICE_FEATURE_UNITS.KILOWATT,
    DEVICE_FEATURE_UNITS.WATT_HOUR,
    DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
  ],
  [DEVICE_FEATURE_CATEGORIES.HOME_OUTPUT_SENSOR]: [
    DEVICE_FEATURE_UNITS.WATT,
    DEVICE_FEATURE_UNITS.KILOWATT,
    DEVICE_FEATURE_UNITS.WATT_HOUR,
    DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
  ],
  [DEVICE_FEATURE_CATEGORIES.BATTERY_STORAGE]: [
    DEVICE_FEATURE_UNITS.PERCENT,
    DEVICE_FEATURE_UNITS.WATT,
    DEVICE_FEATURE_UNITS.KILOWATT,
    DEVICE_FEATURE_UNITS.WATT_HOUR,
    DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
  ],
  [DEVICE_FEATURE_CATEGORIES.ELECTRICAL_VEHICLE_BATTERY]: [
    DEVICE_FEATURE_UNITS.CELSIUS,
    DEVICE_FEATURE_UNITS.FAHRENHEIT,
    DEVICE_FEATURE_UNITS.KILOWATT,
    DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
    DEVICE_FEATURE_UNITS.KM,
    DEVICE_FEATURE_UNITS.MILE,
    DEVICE_FEATURE_UNITS.PERCENT,
    DEVICE_FEATURE_UNITS.VOLT,
  ],
  [DEVICE_FEATURE_CATEGORIES.ELECTRICAL_VEHICLE_CHARGE]: [
    DEVICE_FEATURE_UNITS.AMPERE,
    DEVICE_FEATURE_UNITS.KILOWATT,
    DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
    DEVICE_FEATURE_UNITS.MEGAWATT_HOUR,
    DEVICE_FEATURE_UNITS.PERCENT,
    DEVICE_FEATURE_UNITS.VOLT,
  ],
  [DEVICE_FEATURE_CATEGORIES.ELECTRICAL_VEHICLE_CLIMATE]: [
    DEVICE_FEATURE_UNITS.CELSIUS,
    DEVICE_FEATURE_UNITS.FAHRENHEIT,
  ],
  [DEVICE_FEATURE_CATEGORIES.ELECTRICAL_VEHICLE_DRIVE]: [
    DEVICE_FEATURE_UNITS.MILE_PER_HOUR,
    DEVICE_FEATURE_UNITS.KILOMETER_PER_HOUR,
    DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
    DEVICE_FEATURE_UNITS.WATT_HOUR_PER_KM,
    DEVICE_FEATURE_UNITS.WATT_HOUR_PER_MILE,
    DEVICE_FEATURE_UNITS.KILOWATT_HOUR_PER_100_KM,
    DEVICE_FEATURE_UNITS.KILOWATT_HOUR_PER_100_MILE,
  ],
  [DEVICE_FEATURE_CATEGORIES.ELECTRICAL_VEHICLE_CONSUMPTION]: [
    DEVICE_FEATURE_UNITS.WATT_HOUR_PER_KM,
    DEVICE_FEATURE_UNITS.WATT_HOUR_PER_MILE,
    DEVICE_FEATURE_UNITS.KILOWATT_HOUR_PER_100_KM,
    DEVICE_FEATURE_UNITS.KILOWATT_HOUR_PER_100_MILE,
    DEVICE_FEATURE_UNITS.KM_PER_KILOWATT_HOUR,
    DEVICE_FEATURE_UNITS.MILE_PER_KILOWATT_HOUR,
  ],
  [DEVICE_FEATURE_CATEGORIES.ELECTRICAL_VEHICLE_STATE]: [
    DEVICE_FEATURE_UNITS.KM,
    DEVICE_FEATURE_UNITS.MILE,
    DEVICE_FEATURE_UNITS.BAR,
    DEVICE_FEATURE_UNITS.PSI,
    DEVICE_FEATURE_UNITS.KILO_PASCAL,
  ],
  [DEVICE_FEATURE_CATEGORIES.VOLUME_SENSOR]: [
    DEVICE_FEATURE_UNITS.LITER,
    DEVICE_FEATURE_UNITS.MILLILITER,
    DEVICE_FEATURE_UNITS.CUBIC_METER,
  ],
  [DEVICE_FEATURE_CATEGORIES.WATER_HEATER]: [
    DEVICE_FEATURE_UNITS.CELSIUS,
    DEVICE_FEATURE_UNITS.FAHRENHEIT,
    DEVICE_FEATURE_UNITS.PERCENT,
    DEVICE_FEATURE_UNITS.LITER,
  ],
  [DEVICE_FEATURE_CATEGORIES.WATER_VALVE]: [
    DEVICE_FEATURE_UNITS.CUBIC_METER_PER_HOUR,
    DEVICE_FEATURE_UNITS.SECONDS,
    DEVICE_FEATURE_UNITS.LITER,
  ],
  [DEVICE_FEATURE_CATEGORIES.CURRENCY]: [
    DEVICE_FEATURE_UNITS.EURO,
    DEVICE_FEATURE_UNITS.DOLLAR,
    DEVICE_FEATURE_UNITS.BITCOIN,
    DEVICE_FEATURE_UNITS.LITECOIN,
    DEVICE_FEATURE_UNITS.ETHEREUM,
    DEVICE_FEATURE_UNITS.DOGECOIN,
    DEVICE_FEATURE_UNITS.POUND_STERLING,
  ],
  [DEVICE_FEATURE_CATEGORIES.SPEED_SENSOR]: [
    DEVICE_FEATURE_UNITS.METER_PER_SECOND,
    DEVICE_FEATURE_UNITS.KILOMETER_PER_HOUR,
  ],
  [DEVICE_FEATURE_CATEGORIES.PRECIPITATION_SENSOR]: [
    DEVICE_FEATURE_UNITS.MILLIMETER_PER_HOUR,
    DEVICE_FEATURE_UNITS.MILLIMETER_PER_DAY,
    DEVICE_FEATURE_UNITS.MILLI_VOLT,
  ],
  [DEVICE_FEATURE_CATEGORIES.UV_SENSOR]: [DEVICE_FEATURE_UNITS.UV_INDEX],
  [DEVICE_FEATURE_CATEGORIES.DURATION]: [
    DEVICE_FEATURE_UNITS.MICROSECONDS,
    DEVICE_FEATURE_UNITS.MILLISECONDS,
    DEVICE_FEATURE_UNITS.SECONDS,
    DEVICE_FEATURE_UNITS.MINUTES,
    DEVICE_FEATURE_UNITS.HOURS,
    DEVICE_FEATURE_UNITS.DAYS,
    DEVICE_FEATURE_UNITS.WEEKS,
    DEVICE_FEATURE_UNITS.MONTHS,
    DEVICE_FEATURE_UNITS.YEARS,
  ],
  [DEVICE_FEATURE_CATEGORIES.VOC_SENSOR]: [DEVICE_FEATURE_UNITS.PPB],
  [DEVICE_FEATURE_CATEGORIES.DATA]: [
    DEVICE_FEATURE_UNITS.BIT,
    DEVICE_FEATURE_UNITS.KILOBIT,
    DEVICE_FEATURE_UNITS.MEGABIT,
    DEVICE_FEATURE_UNITS.GIGABIT,
    DEVICE_FEATURE_UNITS.BYTE,
    DEVICE_FEATURE_UNITS.KILOBYTE,
    DEVICE_FEATURE_UNITS.MEGABYTE,
    DEVICE_FEATURE_UNITS.GIGABYTE,
    DEVICE_FEATURE_UNITS.TERABYTE,
  ],
  [DEVICE_FEATURE_CATEGORIES.DATARATE]: [
    DEVICE_FEATURE_UNITS.BITS_PER_SECOND,
    DEVICE_FEATURE_UNITS.KILOBITS_PER_SECOND,
    DEVICE_FEATURE_UNITS.MEGABITS_PER_SECOND,
    DEVICE_FEATURE_UNITS.GIGABITS_PER_SECOND,
    DEVICE_FEATURE_UNITS.BYTES_PER_SECOND,
    DEVICE_FEATURE_UNITS.KILOBYTES_PER_SECOND,
    DEVICE_FEATURE_UNITS.MEGABYTES_PER_SECOND,
    DEVICE_FEATURE_UNITS.GIGABYTES_PER_SECOND,
  ],
  [DEVICE_FEATURE_CATEGORIES.THERMOSTAT]: [DEVICE_FEATURE_UNITS.CELSIUS, DEVICE_FEATURE_UNITS.FAHRENHEIT],
  [DEVICE_FEATURE_CATEGORIES.AIR_CONDITIONING]: [DEVICE_FEATURE_UNITS.CELSIUS, DEVICE_FEATURE_UNITS.FAHRENHEIT],
  [DEVICE_FEATURE_CATEGORIES.FAN]: [DEVICE_FEATURE_UNITS.PERCENT],
  [DEVICE_FEATURE_CATEGORIES.AIRQUALITY_SENSOR]: [DEVICE_FEATURE_UNITS.AQI],
  [DEVICE_FEATURE_CATEGORIES.PH_SENSOR]: [DEVICE_FEATURE_UNITS.PH],
  [DEVICE_FEATURE_CATEGORIES.ORP_SENSOR]: [DEVICE_FEATURE_UNITS.MILLI_VOLT],
  [DEVICE_FEATURE_CATEGORIES.PM25_SENSOR]: [
    [DEVICE_FEATURE_UNITS.MILLIGRAM_PER_CUBIC_METER],
    [DEVICE_FEATURE_UNITS.MICROGRAM_PER_CUBIC_METER],
    [DEVICE_FEATURE_UNITS.NANOGRAM_PER_CUBIC_METER],
  ],
  [DEVICE_FEATURE_CATEGORIES.PM10_SENSOR]: [
    [DEVICE_FEATURE_UNITS.MICROGRAM_PER_CUBIC_METER],
    [DEVICE_FEATURE_UNITS.MICROGRAM_PER_CUBIC_METER],
    [DEVICE_FEATURE_UNITS.NANOGRAM_PER_CUBIC_METER],
  ],
  [DEVICE_FEATURE_CATEGORIES.FORMALDEHYD_SENSOR]: [
    [DEVICE_FEATURE_UNITS.MICROGRAM_PER_CUBIC_METER],
    [DEVICE_FEATURE_UNITS.MICROGRAM_PER_CUBIC_METER],
    [DEVICE_FEATURE_UNITS.NANOGRAM_PER_CUBIC_METER],
  ],
  [DEVICE_FEATURE_CATEGORIES.NO2_SENSOR]: [
    DEVICE_FEATURE_UNITS.MICROGRAM_PER_CUBIC_METER,
    DEVICE_FEATURE_UNITS.MILLIGRAM_PER_CUBIC_METER,
    DEVICE_FEATURE_UNITS.NANOGRAM_PER_CUBIC_METER,
  ],
  [DEVICE_FEATURE_CATEGORIES.O3_SENSOR]: [
    DEVICE_FEATURE_UNITS.MICROGRAM_PER_CUBIC_METER,
    DEVICE_FEATURE_UNITS.MILLIGRAM_PER_CUBIC_METER,
    DEVICE_FEATURE_UNITS.NANOGRAM_PER_CUBIC_METER,
  ],
  [DEVICE_FEATURE_CATEGORIES.SO2_SENSOR]: [
    DEVICE_FEATURE_UNITS.MICROGRAM_PER_CUBIC_METER,
    DEVICE_FEATURE_UNITS.MILLIGRAM_PER_CUBIC_METER,
    DEVICE_FEATURE_UNITS.NANOGRAM_PER_CUBIC_METER,
  ],
  [DEVICE_FEATURE_CATEGORIES.SURFACE]: [
    DEVICE_FEATURE_UNITS.SQUARE_CENTIMETER,
    DEVICE_FEATURE_UNITS.SQUARE_METER,
    DEVICE_FEATURE_UNITS.SQUARE_KILOMETER,
  ],
  [DEVICE_FEATURE_CATEGORIES.BODY_COMPOSITION_SENSOR]: [
    DEVICE_FEATURE_UNITS.KILOGRAM,
    DEVICE_FEATURE_UNITS.POUND,
    DEVICE_FEATURE_UNITS.PERCENT,
  ],
  [DEVICE_FEATURE_CATEGORIES.BLOOD_PRESSURE_SENSOR]: [DEVICE_FEATURE_UNITS.MILLIMETER_OF_MERCURY],
  [DEVICE_FEATURE_CATEGORIES.HEART_RATE_SENSOR]: [DEVICE_FEATURE_UNITS.BEATS_PER_MINUTE],
  [DEVICE_FEATURE_CATEGORIES.BLOOD_OXYGEN_SENSOR]: [DEVICE_FEATURE_UNITS.PERCENT],
};

// Restricts the selectable units to the ones relevant for a given feature type,
// when the category-level list mixes units of different dimensions.
// An empty array means the feature type has no unit at all.
const DEVICE_FEATURE_UNITS_BY_CATEGORY_AND_TYPE = {
  [DEVICE_FEATURE_CATEGORIES.BODY_COMPOSITION_SENSOR]: {
    // Masses, the fat percentage, and body water as a mass or a percentage: each type gets its own units.
    [DEVICE_FEATURE_TYPES.BODY_COMPOSITION_SENSOR.WEIGHT]: [DEVICE_FEATURE_UNITS.KILOGRAM, DEVICE_FEATURE_UNITS.POUND],
    [DEVICE_FEATURE_TYPES.BODY_COMPOSITION_SENSOR.FAT_MASS]: [
      DEVICE_FEATURE_UNITS.KILOGRAM,
      DEVICE_FEATURE_UNITS.POUND,
    ],
    [DEVICE_FEATURE_TYPES.BODY_COMPOSITION_SENSOR.FAT_FREE_MASS]: [
      DEVICE_FEATURE_UNITS.KILOGRAM,
      DEVICE_FEATURE_UNITS.POUND,
    ],
    [DEVICE_FEATURE_TYPES.BODY_COMPOSITION_SENSOR.MUSCLE_MASS]: [
      DEVICE_FEATURE_UNITS.KILOGRAM,
      DEVICE_FEATURE_UNITS.POUND,
    ],
    [DEVICE_FEATURE_TYPES.BODY_COMPOSITION_SENSOR.BONE_MASS]: [
      DEVICE_FEATURE_UNITS.KILOGRAM,
      DEVICE_FEATURE_UNITS.POUND,
    ],
    // Scales publish the body water either as a mass or as a share of the body weight.
    [DEVICE_FEATURE_TYPES.BODY_COMPOSITION_SENSOR.BODY_WATER]: [
      DEVICE_FEATURE_UNITS.KILOGRAM,
      DEVICE_FEATURE_UNITS.POUND,
      DEVICE_FEATURE_UNITS.PERCENT,
    ],
    [DEVICE_FEATURE_TYPES.BODY_COMPOSITION_SENSOR.BODY_FAT_PERCENTAGE]: [DEVICE_FEATURE_UNITS.PERCENT],
  },
  [DEVICE_FEATURE_CATEGORIES.GRID_CARBON_SENSOR]: {
    // The intensity is a mass per energy, the two shares are percentages: without this entry
    // both would offer the whole category list.
    [DEVICE_FEATURE_TYPES.GRID_CARBON_SENSOR.CARBON_INTENSITY]: [DEVICE_FEATURE_UNITS.GRAM_CO2_EQ_PER_KILOWATT_HOUR],
    [DEVICE_FEATURE_TYPES.GRID_CARBON_SENSOR.CARBON_FREE_PERCENTAGE]: [DEVICE_FEATURE_UNITS.PERCENT],
    [DEVICE_FEATURE_TYPES.GRID_CARBON_SENSOR.RENEWABLE_PERCENTAGE]: [DEVICE_FEATURE_UNITS.PERCENT],
  },
  [DEVICE_FEATURE_CATEGORIES.THERMOSTAT]: {
    // The category is a temperature, but four of its types are enums: a preset,
    // the preset in force, an operating mode and a running state carry no unit.
    // Without this entry the MQTT setup and the feature editor would offer °C/°F
    // on all four.
    [DEVICE_FEATURE_TYPES.THERMOSTAT.PRESET]: [],
    [DEVICE_FEATURE_TYPES.THERMOSTAT.MODE]: [],
    [DEVICE_FEATURE_TYPES.THERMOSTAT.OPERATING_STATE]: [],
    [DEVICE_FEATURE_TYPES.THERMOSTAT.ACTIVE_PRESET]: [],
  },
  [DEVICE_FEATURE_CATEGORIES.BATTERY]: {
    // The whole BATTERY category is a percent (the charge level), but a charging flag is a
    // binary and carries no unit: without this entry it would inherit the category percent.
    [DEVICE_FEATURE_TYPES.BATTERY.CHARGING]: [],
  },
  [DEVICE_FEATURE_CATEGORIES.WATER_HEATER]: {
    [DEVICE_FEATURE_TYPES.WATER_HEATER.BINARY]: [],
    [DEVICE_FEATURE_TYPES.WATER_HEATER.MODE]: [],
    [DEVICE_FEATURE_TYPES.WATER_HEATER.TARGET_TEMPERATURE]: [
      DEVICE_FEATURE_UNITS.CELSIUS,
      DEVICE_FEATURE_UNITS.FAHRENHEIT,
    ],
    [DEVICE_FEATURE_TYPES.WATER_HEATER.REMAINING_HOT_WATER]: [DEVICE_FEATURE_UNITS.PERCENT, DEVICE_FEATURE_UNITS.LITER],
    [DEVICE_FEATURE_TYPES.WATER_HEATER.HEATING]: [],
    [DEVICE_FEATURE_TYPES.WATER_HEATER.BOOST]: [],
  },
  [DEVICE_FEATURE_CATEGORIES.WATER_VALVE]: {
    [DEVICE_FEATURE_TYPES.WATER_VALVE.CURRENT_DEVICE_STATUS]: [],
    [DEVICE_FEATURE_TYPES.WATER_VALVE.FLOW]: [
      DEVICE_FEATURE_UNITS.CUBIC_METER_PER_HOUR,
      DEVICE_FEATURE_UNITS.CUBIC_METER_PER_SECOND,
    ],
    [DEVICE_FEATURE_TYPES.WATER_VALVE.AUTO_CLOSE_WHEN_WATER_SHORTAGE]: [],
    [DEVICE_FEATURE_TYPES.WATER_VALVE.VALVE_WORK_STATE]: [],
    [DEVICE_FEATURE_TYPES.WATER_VALVE.REAL_TIME_IRRIGATION_DURATION]: [DEVICE_FEATURE_UNITS.SECONDS],
    [DEVICE_FEATURE_TYPES.WATER_VALVE.REAL_TIME_IRRIGATION_VOLUME]: [DEVICE_FEATURE_UNITS.LITER],
    [DEVICE_FEATURE_TYPES.WATER_VALVE.DAILY_IRRIGATION_VOLUME]: [DEVICE_FEATURE_UNITS.LITER],
  },
  [DEVICE_FEATURE_CATEGORIES.MUSIC]: {
    // the two time values of a player are seconds; the rest of the category carries no unit
    // except the volume percent
    [DEVICE_FEATURE_TYPES.MUSIC.DURATION]: [DEVICE_FEATURE_UNITS.SECONDS],
    [DEVICE_FEATURE_TYPES.MUSIC.POSITION]: [DEVICE_FEATURE_UNITS.SECONDS],
  },
};

// The music types whose state is a string (last_value_string): the core routes them to
// saveStringState by category + type, whatever the shape of the event, exactly like
// text/text (capabilities/music.md, section 1).
const MUSIC_STRING_FEATURE_TYPES = [
  DEVICE_FEATURE_TYPES.MUSIC.TITLE,
  DEVICE_FEATURE_TYPES.MUSIC.ARTIST,
  DEVICE_FEATURE_TYPES.MUSIC.ALBUM,
  DEVICE_FEATURE_TYPES.MUSIC.ARTWORK,
];
// a title, an artist or an album is truncated at this length by the core
const MAX_MUSIC_TEXT_LENGTH = 200;
// an artwork state is an image key served by the player's integration, never a URL
const MUSIC_ARTWORK_KEY_REGEX = /^[a-z0-9][a-z0-9-]{0,63}$/;

const MEASUREMENT_UNITS = {
  US: 'us',
  METRIC: 'metric',
};

const ACTIONS_STATUS = {
  PENDING: 'pending',
  SUCCESS: 'success',
  FAILED: 'failed',
};

const DEVICE_POLL_FREQUENCIES = {
  EVERY_MINUTES: 60 * 1000,
  EVERY_30_SECONDS: 30 * 1000,
  EVERY_15_SECONDS: 15 * 1000,
  EVERY_10_SECONDS: 10 * 1000,
  EVERY_2_SECONDS: 2 * 1000,
  EVERY_SECONDS: 1 * 1000,
};

const DEVICE_ROTATION = {
  DEGREES_0: '0',
  DEGREES_90: '90',
  DEGREES_180: '180',
  DEGREES_270: '270',
};

const WEBSOCKET_MESSAGE_TYPES = {
  ALARM: {
    ARMING: 'alarm.arming',
    ARMED: 'alarm.armed',
    DISARMED: 'alarm.disarmed',
    PARTIALLY_ARMED: 'alarm.partial-arm',
    PANIC: 'alarm.panic',
  },
  BACKUP: {
    DOWNLOADED: 'backup.downloaded',
  },
  CALENDAR: {
    UPDATED: 'calendar.updated',
  },
  DEVICE: {
    NEW_STATE: 'device.new-state',
    NEW_STRING_STATE: 'device.new-string-state',
    // A value a user asked for could not be set on the device: sent to that user only,
    // with one of DEVICE_SET_VALUE_ERROR_CAUSES
    SET_VALUE_ERROR: 'device.set-value-error',
  },
  JOB: {
    NEW: 'job.new',
    UPDATED: 'job.updated',
  },
  MESSAGE: {
    NEW: 'message.new',
    SENT: 'message.sent',
    AI_THINKING: 'message.ai-thinking',
  },
  VOICE_ASSISTANT: {
    TRANSCRIPTION: 'voice-assistant.transcription',
    RESPONSE: 'voice-assistant.response',
    PROCESSING: 'voice-assistant.processing',
    ERROR: 'voice-assistant.error',
  },
  AUTHENTICATION: {
    REQUEST: 'authenticate.request',
    INTEGRATION_REQUEST: 'authenticate.integration-request',
    CONNECTED: 'authentication.connected',
  },
  GATEWAY: {
    BACKUP_UPLOAD_PROGRESS: 'gateway.backup-upload-progress',
    BACKUP_DOWNLOAD_PROGRESS: 'gateway.backup-download-progress',
    SUBSCRIPTION_STATUS_CHANGED: 'gateway.subscription-status-changed',
  },
  SCENE: {
    EXECUTING_ACTION: 'scene.executing-action',
    FINISHED_EXECUTING_ACTION: 'scene.finished-executing-action',
    STARTED: 'scene.started',
    STOPPED: 'scene.stopped',
  },
  THERMOSTAT: {
    CONFIG_UPDATED: 'thermostat.config-updated',
    PRESET_UPDATED: 'thermostat.preset-updated',
    MANUAL_MODE_UPDATED: 'thermostat.manual-mode-updated',
  },
  SYSTEM: {
    VACUUM_FINISHED: 'system.vacuum-finished',
    WATCHTOWER_LOG: 'system.watchtower-log',
    UPGRADE_ERROR: 'system.upgrade-error',
  },
  LOCATION: {
    NEW: 'location.new',
  },
  USER_PRESENCE: {
    LEFT_HOME: 'user.left-home',
    BACK_HOME: 'user.back-home',
    SEEN_AT_HOME: 'user.seen-at-home',
  },
  LAN: {
    SCANNING: 'lan.scanning',
  },
  MQTT: {
    CONNECTED: 'mqtt.connected',
    ERROR: 'mqtt.error',
    INSTALLATION_STATUS: 'mqtt.install-status',
    DEBUG_NEW_MQTT_MESSAGE: 'mqtt.debug.new-mqtt-message',
    HA_DISCOVERY_DEVICES_UPDATED: 'mqtt.ha-discovery.devices-updated',
  },
  ZWAVEJS_UI: {
    CONNECTED: 'zwavejs-ui.connected',
    ERROR: 'zwavejs-ui.error',
    SCAN_COMPLETED: 'zwavejs-ui.scan-completed',
  },
  ZIGBEE2MQTT: {
    DISCOVER: 'zigbee2mqtt.discover',
    STATUS_CHANGE: 'zigbee2mqtt.status-change',
    PERMIT_JOIN: 'zigbee2mqtt.permit-join',
    // the devices seen joining since joining last opened, and where each stands
    PAIRING: 'zigbee2mqtt.pairing',
    // the progress of an installation, sent at most twice a second
    INSTALL_PROGRESS: 'zigbee2mqtt.install-progress',
  },
  XIAOMI: {
    NEW_DEVICE: 'xiaomi.new-device',
  },
  TASMOTA: {
    NEW_MQTT_DEVICE: 'tasmota.new-mqtt-device',
    NEW_HTTP_DEVICE: 'tasmota.new-http-device',
  },
  BLUETOOTH: {
    STATE: 'bluetooth.status',
    DISCOVER: 'bluetooth.discover',
  },
  EWELINK: {
    CONNECTED: 'ewelink.connected',
    NEW_DEVICE: 'ewelink.new-device',
    ERROR: 'ewelink.error',
  },
  NUKI: {
    CONNECTED: 'nuki.connected',
    NEW_MQTT_DEVICE: 'nuki.new-mqtt-device',
    NEW_HTTP_DEVICE: 'nuki.new-http-device',
    ERROR: 'nuki.error',
  },
  BROADLINK: {
    LEARN_MODE: 'broadlink.learn',
    SEND_MODE: 'broadlink.send',
  },
  TUYA: {
    STATUS: 'tuya.status',
    DISCOVER: 'tuya.discover',
    ERROR: 'tuya.error',
  },
  NETATMO: {
    STATUS: 'netatmo.status',
    ERROR: {
      CONNECTED: 'netatmo.error-connected',
      CONNECTING: 'netatmo.error-connecting',
      PROCESSING_TOKEN: 'netatmo.error-processing-token',
    },
  },
  MELCLOUD: {
    STATUS: 'melcloud.status',
    DISCOVER: 'melcloud.discover',
  },
  NODERED: {
    STATUS_CHANGE: 'nodered.status-change',
    MQTT_ERROR: 'nodered.mqtt-error',
  },
  MATTERBRIDGE: {
    STATUS_CHANGE: 'matterbridge.status-change',
  },
  EXTERNAL_INTEGRATION: {
    STATUS_CHANGED: 'external-integration.status-changed',
    DISCOVERED_DEVICES_UPDATED: 'external-integration.discovered-devices-updated',
    CONNECTION_STATUS_UPDATED: 'external-integration.connection-status-updated',
    DEVICE_SET_VALUE: 'external-integration.device.set-value',
    DEVICE_POLL: 'external-integration.device.poll',
    COMMAND_RESULT: 'external-integration.command-result',
    SCAN_REQUEST: 'external-integration.scan-request',
    DEVICE_CREATED: 'external-integration.device-created',
    DEVICE_UPDATED: 'external-integration.device-updated',
    DEVICE_DELETED: 'external-integration.device-deleted',
    HEARTBEAT: 'external-integration.heartbeat',
    CONFIG_UPDATED: 'external-integration.config-updated',
    MESSAGE_SEND: 'external-integration.message.send',
    HARDWARE_UPDATED: 'external-integration.hardware-updated',
    OAUTH_GET_AUTHORIZE_URL: 'external-integration.oauth.get-authorize-url',
    OAUTH_CALLBACK: 'external-integration.oauth.callback',
    ACTION_RUN: 'external-integration.action.run',
    AI_CHAT: 'external-integration.ai.chat',
    CAMERA_GET_IMAGE: 'external-integration.camera.get-image',
    WEATHER_GET: 'external-integration.weather.get',
    WEATHER_GET_IMAGE: 'external-integration.weather.get-image',
    WEATHER_REFRESH: 'external-integration.weather.refresh',
    TTS_SYNTHESIZE: 'external-integration.tts.synthesize',
    DEVICE_TRANSPORT_UPDATED: 'external-integration.device-transport-updated',
    WEBHOOK_RECEIVED: 'external-integration.webhook.received',
    WEBHOOK_REQUEST: 'external-integration.webhook.request',
    WEBHOOK_UPDATED: 'external-integration.webhook-updated',
    CALENDAR_ACCOUNT_UPDATED: 'external-integration.calendar.account-updated',
    SCENE_ACTION_RUN: 'external-integration.scene-action.run',
    // dashboard widgets declared by integrations (capabilities/dashboard-widgets.md)
    WIDGET_GET: 'external-integration.widget.get',
    WIDGET_GET_IMAGE: 'external-integration.widget.get-image',
    WIDGET_ACTION: 'external-integration.widget.action',
    WIDGET_REFRESH: 'external-integration.widget.refresh',
    WIDGET_UPDATED: 'external-integration.widget-updated',
    // energy contracts capability (capabilities/energy-contracts.md)
    ENERGY_CONTRACT_PRICE: 'external-integration.energy-contract.price',
    ENERGY_CONTRACT_CURRENT: 'external-integration.energy-contract.current',
    ENERGY_CALENDAR_REFRESH: 'external-integration.energy-calendar.refresh',
    // music players: on-demand catalog, queue and artwork (capabilities/music.md)
    MUSIC_BROWSE: 'external-integration.music.browse',
    MUSIC_SEARCH: 'external-integration.music.search',
    MUSIC_PLAY: 'external-integration.music.play',
    MUSIC_QUEUE_GET: 'external-integration.music.queue-get',
    MUSIC_QUEUE_PLAY: 'external-integration.music.queue-play',
    MUSIC_GET_ARTWORK: 'external-integration.music.get-artwork',
  },
};

const DASHBOARD_TYPE = {
  MAIN: 'main',
};

const DASHBOARD_VISIBILITY = {
  PRIVATE: 'private',
  PUBLIC: 'public',
};

const DASHBOARD_BOX_TYPE = {
  ALARM: 'alarm',
  WEATHER: 'weather',
  TEMPERATURE_IN_ROOM: 'temperature-in-room',
  HUMIDITY_IN_ROOM: 'humidity-in-room',
  USER_PRESENCE: 'user-presence',
  CAMERA: 'camera',
  DEVICES_IN_ROOM: 'devices-in-room',
  DEVICES: 'devices',
  CHART: 'chart',
  ECOWATT: 'ecowatt',
  EDF_TEMPO: 'edf-tempo',
  CLOCK: 'clock',
  SCENE: 'scene',
  MUSIC: 'music',
  GAUGE: 'gauge',
  ENERGY_CONSUMPTION: 'energy-consumption',
  // current electricity price of a contract (docs/specs/energy-contracts.md 8.2)
  ENERGY_PRICE: 'energy-price',
  VOICE_ASSISTANT: 'voice-assistant',
  LINK: 'link',
  PHOTO: 'photo',
  SUN: 'sun',
  CHIPS: 'chips',
  HOUSE_VIEW: 'house-view',
  ACTIONS: 'actions',
  // one core box type serving every widget declared by an external integration
  EXTERNAL_WIDGET: 'external-widget',
  THERMOSTAT: 'thermostat',
};

const DASHBOARD_WIDTH = {
  STANDARD: 'standard',
  FULL: 'full',
};

// Order of a section's widgets on a phone, where its columns stack: column
// by column (the historic order, the default) or row by row (the first
// widget of every column, then the second of every column…)
const DASHBOARD_SECTION_MOBILE_ORDER = {
  COLUMNS: 'columns',
  ROWS: 'rows',
};

// Built-in CSS background scenes of the Horizon theme (no external images:
// they weigh nothing, stay crisp at any resolution and work offline)
const DASHBOARD_BACKGROUND_SCENE = {
  HORIZON: 'horizon',
  AURORA: 'aurora',
  DUSK: 'dusk',
  FOREST: 'forest',
  LAGOON: 'lagoon',
  SAND: 'sand',
  LAVENDER: 'lavender',
  MIST: 'mist',
};

// Maximum number of entries in the list fields of a dashboard box. Shared by
// the box schema (server/models/dashboard.js) and the box editors, which stop
// adding entries at the cap and say so, instead of letting the save fail
// (docs/specs/dashboard-flexible-layout-and-widgets.md).
const DASHBOARD_BOX_MAX_ITEMS = {
  // house-view: a whole house is easily one temperature + one humidity + one
  // opening per room, so the pins get more room than the compact bars
  HOUSE_VIEW_PINS: 50,
  CHIPS: 20,
  ACTIONS: 20,
};

// Why a value asked by a user could not be set (WEBSOCKET_MESSAGE_TYPES.DEVICE.SET_VALUE_ERROR):
// the front picks its sentence from it, the raw error never leaves the server
const DEVICE_SET_VALUE_ERROR_CAUSES = {
  // the integration could not drive the device (no answer, error of the device or of its cloud)
  UNREACHABLE: 'unreachable',
  // the integration of the device is not configured, or not connected
  NOT_CONFIGURED: 'not-configured',
  // the device, its feature or its integration no longer exists
  NOT_FOUND: 'not-found',
  // the value was refused before anything was sent to the device
  REFUSED: 'refused',
  // the text could not be turned into speech: the device was not reached for
  VOICE_UNAVAILABLE: 'voice-unavailable',
  // the same, because Gladys Plus is the voice and there is no subscription
  VOICE_SUBSCRIPTION_REQUIRED: 'voice-subscription-required',
  // the same, because Gladys Plus is the voice and its quota is reached
  VOICE_QUOTA_REACHED: 'voice-quota-reached',
};

const ERROR_MESSAGES = {
  HOUSE_HAS_NO_COORDINATES: 'HOUSE_HAS_NO_COORDINATES',
  SERVICE_NOT_CONFIGURED: 'SERVICE_NOT_CONFIGURED',
  REQUEST_TO_THIRD_PARTY_FAILED: 'REQUEST_TO_THIRD_PARTY_FAILED',
  INVALID_ACCESS_TOKEN: 'INVALID_ACCESS_TOKEN',
  NO_CONNECTED_TO_THE_INTERNET: 'NO_CONNECTED_TO_THE_INTERNET',
  GLADYS_PLUS_PAYMENT_REQUIRED: 'GLADYS_PLUS_PAYMENT_REQUIRED',
  BACKUP_ALREADY_IN_PROGRESS: 'BACKUP_ALREADY_IN_PROGRESS',
  // Gladys Plus recovery codes generated from this instance (settings > Gladys Plus)
  GATEWAY_USER_NOT_FOUND: 'GATEWAY_USER_NOT_FOUND',
  GATEWAY_TWO_FACTOR_NOT_ENABLED: 'GATEWAY_TWO_FACTOR_NOT_ENABLED',
  WRONG_PASSWORD: 'WRONG_PASSWORD',
  // an integration widget answered with a content version this Gladys does
  // not render: the remedy is on the user's side (upgrade), not the integration's
  WIDGET_CONTENT_VERSION_UNSUPPORTED: 'WIDGET_CONTENT_VERSION_UNSUPPORTED',
};

const DEVICE_FEATURE_STATE_AGGREGATE_TYPES = {
  MONTHLY: 'monthly',
  DAILY: 'daily',
  HOURLY: 'hourly',
};

// Columns of t_device_feature holding the current STATE of a feature, not its definition: they are
// written by device.saveState / device.saveStringState and by the aggregation jobs, never by a device
// save. device.create ignores them on a feature that already exists: a caller saving a device sends back
// the features it read earlier (the MQTT device page posts the whole device just to append one feature),
// and letting them through rolled every existing feature back to the value the client had in hand. They
// are only accepted when the feature is created, so an integration can declare a first value along with
// a brand new feature (lan-manager does it for presence). The frontend leaves them out of the device it
// posts back (stripDeviceStatesForSave): a camera image alone (camera/image, up to 150 kB of base64)
// would push the save past the 100 kB JSON bound of the API.
const DEVICE_FEATURE_STATE_COLUMNS = [
  'last_value',
  'last_value_string',
  'last_value_changed',
  'last_hourly_aggregate',
  'last_daily_aggregate',
  'last_monthly_aggregate',
];

const DEFAULT_AGGREGATES_POLICY_IN_DAYS = {
  [DEVICE_FEATURE_STATE_AGGREGATE_TYPES.HOURLY]: 6 * 30,
  [DEVICE_FEATURE_STATE_AGGREGATE_TYPES.DAILY]: 365,
  [DEVICE_FEATURE_STATE_AGGREGATE_TYPES.MONTHLY]: 5 * 365,
};

const SYSTEM_UPGRADE_ERROR_CODES = {
  // Gladys runs on an immutable image reference, no upgrade can ever be applied
  IMAGE_TAG_PINNED: 'IMAGE_TAG_PINNED',
  // the new Gladys image could not be downloaded, Docker's error is attached
  IMAGE_PULL_FAILED: 'IMAGE_PULL_FAILED',
  // the download of the new Gladys image did not finish in time and was stopped
  IMAGE_PULL_TIMEOUT: 'IMAGE_PULL_TIMEOUT',
  // the new Gladys image could not be downloaded because the disk is full
  NOT_ENOUGH_DISK_SPACE: 'NOT_ENOUGH_DISK_SPACE',
  // Watchtower ran fine but found no new image to install
  NO_UPDATE_APPLIED: 'NO_UPDATE_APPLIED',
  // the Watchtower container exited with a non-zero status code
  WATCHTOWER_FAILED: 'WATCHTOWER_FAILED',
  // the Watchtower container was still running after the timeout
  WATCHTOWER_TIMEOUT: 'WATCHTOWER_TIMEOUT',
  // the container running Gladys could not be identified
  GLADYS_CONTAINER_NOT_FOUND: 'GLADYS_CONTAINER_NOT_FOUND',
  UNKNOWN_ERROR: 'UNKNOWN_ERROR',
};

const JOB_TYPES = {
  HOURLY_DEVICE_STATE_AGGREGATE: 'hourly-device-state-aggregate',
  DAILY_DEVICE_STATE_AGGREGATE: 'daily-device-state-aggregate',
  MONTHLY_DEVICE_STATE_AGGREGATE: 'monthly-device-state-aggregate',
  GLADYS_GATEWAY_BACKUP: 'gladys-gateway-backup',
  DEVICE_STATES_PURGE_SINGLE_FEATURE: 'device-state-purge-single-feature',
  DEVICE_STATES_PURGE: 'device-state-purge',
  DEVICE_STATES_PURGE_ALL_SQLITE_STATES: 'device-state-purge-all-sqlite-states',
  DEVICE_STATES_PURGE_ORPHANED_DUCKDB_STATES: 'device-state-purge-orphaned-duckdb-states',
  VACUUM: 'vacuum',
  SERVICE_ZIGBEE2MQTT_BACKUP: 'service-zigbee2mqtt-backup',
  SERVICE_ZIGBEE2MQTT_INSTALL: 'service-zigbee2mqtt-install',
  SERVICE_NODE_RED_BACKUP: 'service-node-red-backup',
  SERVICE_MATTER_BACKUP: 'service-matter-backup',
  MIGRATE_SQLITE_TO_DUCKDB: 'migrate-sqlite-to-duckdb',
  ENERGY_MONITORING_COST_CALCULATION_THIRTY_MINUTES: 'energy-monitoring-cost-calculation-thirty-minutes',
  ENERGY_MONITORING_COST_CALCULATION_YESTERDAY: 'energy-monitoring-cost-calculation-yesterday',
  ENERGY_MONITORING_COST_CALCULATION_BEGINNING: 'energy-monitoring-cost-calculation-beginning',
  ENERGY_MONITORING_CONSUMPTION_FROM_INDEX_THIRTY_MINUTES: 'energy-monitoring-consumption-from-index-thirty-minutes',
  ENERGY_MONITORING_CONSUMPTION_FROM_INDEX_BEGINNING: 'energy-monitoring-consumption-from-index-beginning',
  ENERGY_MONITORING_PRODUCTION_FROM_INDEX_THIRTY_MINUTES: 'energy-monitoring-production-from-index-thirty-minutes',
  ENERGY_MONITORING_PRODUCTION_FROM_INDEX_BEGINNING: 'energy-monitoring-production-from-index-beginning',
  ENERGY_MONITORING_COST_CALCULATION_CALENDAR: 'energy-monitoring-cost-calculation-calendar',
  ENERGY_MONITORING_COST_CALCULATION_CONTRACT: 'energy-monitoring-cost-calculation-contract',
  ENERGY_MONITORING_BILLING_PERIOD_END: 'energy-monitoring-billing-period-end',
  ENERGY_MONITORING_DELEGATED_CATCH_UP: 'energy-monitoring-delegated-catch-up',
  SERVICE_ENEDIS_SYNC: 'service-enedis-sync',
  AI_WEEKLY_DIGEST: 'ai-weekly-digest',
  DEVICE_MIGRATE: 'device-migrate',
  DEVICE_DESTROY: 'device-destroy',
};

const JOB_STATUS = {
  IN_PROGRESS: 'in-progress',
  SUCCESS: 'success',
  FAILED: 'failed',
};

const JOB_ERROR_TYPES = {
  PURGED_WHEN_RESTARTED: 'purged-when-restarted',
  UNKNOWN_ERROR: 'unknown-error',
};

const DEFAULT_VALUE_HUMIDITY = {
  MINIMUM: 45,
  MAXIMUM: 60,
};

const DEFAULT_VALUE_TEMPERATURE = {
  MINIMUM: 17,
  MAXIMUM: 24,
};

const ALARM_MODES = {
  DISARMED: 'disarmed',
  ARMED: 'armed',
  PARTIALLY_ARMED: 'partially-armed',
  PANIC: 'panic',
};

const ENERGY_CONTRACT_TYPES = {
  // Generic base contract
  BASE: 'base',
  // Generic peak off peak contract
  PEAK_OFF_PEAK: 'peak-off-peak',
  // EDF Tempo
  EDF_TEMPO: 'edf-tempo',
};

const ENERGY_PRICE_TYPES = {
  CONSUMPTION: 'consumption',
  SUBSCRIPTION: 'subscription',
};

const ENERGY_PRICE_DAY_TYPES = {
  RED: 'red',
  BLUE: 'blue',
  WHITE: 'white',
};

// Energy contracts (docs/specs/energy-contracts.md, section 4)
const ENERGY_CONTRACT_PROVIDER_KINDS = {
  COMMUNITY: 'community',
  INTEGRATION: 'integration',
  INTERNAL: 'internal',
  USER: 'user',
};

const ENERGY_CONTRACT_PRICING_MODES = {
  RULES: 'rules',
  DELEGATED: 'delegated',
};

const ENERGY_CONTRACT_STATUS = {
  ACTIVE: 'active',
  SCHEDULED: 'scheduled',
  EXPIRED: 'expired',
  ORPHANED: 'orphaned',
};

const ENERGY_CONTRACT_ENERGY_TYPES = {
  ELECTRICITY: 'electricity',
  GAS: 'gas',
  WATER: 'water',
};

const ENERGY_CONTRACT_DIRECTIONS = {
  CONSUMPTION: 'consumption',
  PRODUCTION: 'production',
};

const ENERGY_CONTRACT_POWER_UNITS = {
  KVA: 'kVA',
  KW: 'kW',
};

const TARIFF_CALENDAR_GRANULARITIES = {
  DAY: 'day',
  THIRTY_MINUTES: 'thirty_minutes',
  FIFTEEN_MINUTES: 'fifteen_minutes',
};

const AI_CHAT_TOOL_CATEGORIES = {
  SCENES: 'scenes',
  DEVICE_CONTROL: 'device_control',
  DEVICE_QUERY: 'device_query',
  WEATHER: 'weather',
  WEB_AND_TIME: 'web_and_time',
  OTHER: 'other',
};

// Explicit purpose of each AI request, sent to the Gladys Gateway so the
// backend can pick the right model and reasoning settings per request type
// without inspecting message content.
const AI_CHAT_PURPOSES = {
  CHAT: 'chat',
  INTENT_CLASSIFICATION: 'intent-classification',
  WEEKLY_DIGEST: 'weekly-digest',
};

// Tag automatically added to every scene created by the AI through the
// scene.create tool, so those scenes can be found back in the scene list.
const AI_GENERATED_SCENE_TAG = 'AI';

const createList = (obj) => {
  const list = [];
  Object.keys(obj).forEach((key) => {
    if (typeof obj[key] === 'object') {
      Object.keys(obj[key]).forEach((secondKey) => {
        list.push(obj[key][secondKey]);
      });
    } else {
      list.push(obj[key]);
    }
  });
  return list;
};

// build lists from object
const EVENT_LIST = createList(EVENTS);
const LIFE_EVENT_LIST = createList(LIFE_EVENTS);
const ACTION_LIST = createList(ACTIONS);
const CONDITION_LIST = createList(CONDITIONS);
const DEVICE_FEATURE_CATEGORIES_LIST = createList(DEVICE_FEATURE_CATEGORIES);
const DEVICE_FEATURE_TYPES_LIST = createList(DEVICE_FEATURE_TYPES);
const USER_ROLE_LIST = createList(USER_ROLE);
const AVAILABLE_LANGUAGES_LIST = createList(AVAILABLE_LANGUAGES);
const SESSION_TOKEN_TYPE_LIST = createList(SESSION_TOKEN_TYPES);
const DEVICE_FEATURE_UNITS_LIST = createList(DEVICE_FEATURE_UNITS);
const DASHBOARD_TYPE_LIST = createList(DASHBOARD_TYPE);
const DASHBOARD_VISIBILITY_LIST = createList(DASHBOARD_VISIBILITY);
const DASHBOARD_BOX_TYPE_LIST = createList(DASHBOARD_BOX_TYPE);
const DASHBOARD_WIDTH_LIST = createList(DASHBOARD_WIDTH);
const DASHBOARD_SECTION_MOBILE_ORDER_LIST = createList(DASHBOARD_SECTION_MOBILE_ORDER);
const DASHBOARD_BACKGROUND_SCENE_LIST = createList(DASHBOARD_BACKGROUND_SCENE);
const DEVICE_FEATURE_STATE_AGGREGATE_TYPES_LIST = createList(DEVICE_FEATURE_STATE_AGGREGATE_TYPES);
const JOB_TYPES_LIST = createList(JOB_TYPES);
const JOB_STATUS_LIST = createList(JOB_STATUS);
const JOB_ERROR_TYPES_LIST = createList(JOB_ERROR_TYPES);
const ALARM_MODES_LIST = createList(ALARM_MODES);
const AI_CHAT_TOOL_CATEGORIES_LIST = createList(AI_CHAT_TOOL_CATEGORIES);
const ENERGY_CONTRACT_TYPES_LIST = createList(ENERGY_CONTRACT_TYPES);
const ENERGY_PRICE_TYPES_LIST = createList(ENERGY_PRICE_TYPES);
const ENERGY_PRICE_DAY_TYPES_LIST = createList(ENERGY_PRICE_DAY_TYPES);
const ENERGY_CONTRACT_PROVIDER_KINDS_LIST = createList(ENERGY_CONTRACT_PROVIDER_KINDS);
const ENERGY_CONTRACT_PRICING_MODES_LIST = createList(ENERGY_CONTRACT_PRICING_MODES);
const ENERGY_CONTRACT_ENERGY_TYPES_LIST = createList(ENERGY_CONTRACT_ENERGY_TYPES);
const ENERGY_CONTRACT_DIRECTIONS_LIST = createList(ENERGY_CONTRACT_DIRECTIONS);
const ENERGY_CONTRACT_POWER_UNITS_LIST = createList(ENERGY_CONTRACT_POWER_UNITS);
const TARIFF_CALENDAR_GRANULARITIES_LIST = createList(TARIFF_CALENDAR_GRANULARITIES);

module.exports.STATE = STATE;
module.exports.BUTTON_STATUS = BUTTON_STATUS;
module.exports.BUTTON_PUSH = BUTTON_PUSH;
module.exports.COVER_STATE = COVER_STATE;
module.exports.LOCK = LOCK;
module.exports.SIREN_LMH_VOLUME = SIREN_LMH_VOLUME;
module.exports.SIREN_MODE = SIREN_MODE;
module.exports.AC_MODE = AC_MODE;
module.exports.CAMERA_MOVE = CAMERA_MOVE;
module.exports.THERMOSTAT_MODE = THERMOSTAT_MODE;
module.exports.THERMOSTAT_OPERATING_STATE = THERMOSTAT_OPERATING_STATE;
module.exports.THERMOSTAT_PRESET = THERMOSTAT_PRESET;
module.exports.THERMOSTAT_ACTIVE_PRESET = THERMOSTAT_ACTIVE_PRESET;
module.exports.FAN_MODE = FAN_MODE;
module.exports.FAN_AIRFLOW_DIRECTION = FAN_AIRFLOW_DIRECTION;
module.exports.FAN_ROCK_SETTING = FAN_ROCK_SETTING;
module.exports.FAN_WIND_SETTING = FAN_WIND_SETTING;
module.exports.getFanFeatureOptions = getFanFeatureOptions;
module.exports.AC_FAN_SPEED = AC_FAN_SPEED;
module.exports.AC_SWING_HORIZONTAL = AC_SWING_HORIZONTAL;
module.exports.AC_SWING_VERTICAL = AC_SWING_VERTICAL;
module.exports.PILOT_WIRE_MODE = PILOT_WIRE_MODE;
module.exports.VACUUM_CLEANER_STATE = VACUUM_CLEANER_STATE;
module.exports.VACUUM_CLEANER_MODE = VACUUM_CLEANER_MODE;
module.exports.VACUUM_CLEANER_CLEAN_MODE = VACUUM_CLEANER_CLEAN_MODE;
module.exports.CHARGING_STATION_CONNECTOR_STATUS = CHARGING_STATION_CONNECTOR_STATUS;
module.exports.CHARGING_STATION_CHARGING_STATE = CHARGING_STATION_CHARGING_STATE;
module.exports.LIQUID_STATE = LIQUID_STATE;
module.exports.WATER_HEATER_MODE = WATER_HEATER_MODE;
module.exports.WATER_VALVE_CURRENT_DEVICE_STATUS = WATER_VALVE_CURRENT_DEVICE_STATUS;
module.exports.CONTAMINATION_STATE = CONTAMINATION_STATE;
module.exports.EVENTS = EVENTS;
module.exports.LIFE_EVENTS = LIFE_EVENTS;
module.exports.STATES = STATES;
module.exports.CONDITIONS = CONDITIONS;
module.exports.COMPARISON_OPERATORS = COMPARISON_OPERATORS;
module.exports.ANY_CHANGE_OPERATOR = ANY_CHANGE_OPERATOR;
module.exports.TRIGGER_OPERATORS = TRIGGER_OPERATORS;
module.exports.TIME_RANGE_EVENTS = TIME_RANGE_EVENTS;
module.exports.ACTIONS = ACTIONS;
module.exports.CONDITION_ACTIONS = CONDITION_ACTIONS;
module.exports.INTENTS = INTENTS;
module.exports.DEVICE_FEATURE_CATEGORIES = DEVICE_FEATURE_CATEGORIES;
module.exports.DEVICE_FEATURE_TYPES = DEVICE_FEATURE_TYPES;
module.exports.MEASUREMENT_UNITS = MEASUREMENT_UNITS;
module.exports.ACTIONS_STATUS = ACTIONS_STATUS;
module.exports.USER_ROLE = USER_ROLE;
module.exports.AVAILABLE_LANGUAGES = AVAILABLE_LANGUAGES;
module.exports.SESSION_TOKEN_TYPES = SESSION_TOKEN_TYPES;

module.exports.EVENT_LIST = EVENT_LIST;
module.exports.LIFE_EVENT_LIST = LIFE_EVENT_LIST;
module.exports.ACTION_LIST = ACTION_LIST;
module.exports.CONDITION_LIST = CONDITION_LIST;
module.exports.DEVICE_FEATURE_CATEGORIES_LIST = DEVICE_FEATURE_CATEGORIES_LIST;
module.exports.DEVICE_FEATURE_TYPES_LIST = DEVICE_FEATURE_TYPES_LIST;
module.exports.USER_ROLE_LIST = USER_ROLE_LIST;
module.exports.AVAILABLE_LANGUAGES_LIST = AVAILABLE_LANGUAGES_LIST;
module.exports.SESSION_TOKEN_TYPE_LIST = SESSION_TOKEN_TYPE_LIST;

module.exports.DEVICE_POLL_FREQUENCIES = DEVICE_POLL_FREQUENCIES;
module.exports.DEVICE_POLL_FREQUENCIES_LIST = createList(DEVICE_POLL_FREQUENCIES);

module.exports.DEVICE_ROTATION = DEVICE_ROTATION;

module.exports.WEBSOCKET_MESSAGE_TYPES = WEBSOCKET_MESSAGE_TYPES;

module.exports.DEVICE_FEATURE_UNITS = DEVICE_FEATURE_UNITS;
module.exports.DEVICE_FEATURE_UNITS_LIST = DEVICE_FEATURE_UNITS_LIST;

module.exports.DEVICE_FEATURE_UNITS_BY_CATEGORY = DEVICE_FEATURE_UNITS_BY_CATEGORY;
module.exports.DEVICE_FEATURE_UNITS_BY_CATEGORY_AND_TYPE = DEVICE_FEATURE_UNITS_BY_CATEGORY_AND_TYPE;

module.exports.SERVICE_STATUS = SERVICE_STATUS;
module.exports.SERVICE_STATUS_LIST = createList(SERVICE_STATUS);

module.exports.SERVICE_TYPES = SERVICE_TYPES;
module.exports.MESSAGE_GLADYS_ONLY_SERVICE = MESSAGE_GLADYS_ONLY_SERVICE;
module.exports.SERVICE_TYPES_LIST = createList(SERVICE_TYPES);
module.exports.CALENDAR_TYPES = CALENDAR_TYPES;

module.exports.INTEGRATION_CATALOG_CATEGORIES = INTEGRATION_CATALOG_CATEGORIES;

module.exports.SYSTEM_VARIABLE_NAMES = SYSTEM_VARIABLE_NAMES;
module.exports.DEFAULT_TIMEZONE = DEFAULT_TIMEZONE;

module.exports.MDNS = MDNS;
module.exports.normalizeMdnsHostname = normalizeMdnsHostname;

module.exports.DASHBOARD_TYPE = DASHBOARD_TYPE;
module.exports.DASHBOARD_VISIBILITY = DASHBOARD_VISIBILITY;
module.exports.DASHBOARD_VISIBILITY_LIST = DASHBOARD_VISIBILITY_LIST;
module.exports.DASHBOARD_TYPE_LIST = DASHBOARD_TYPE_LIST;
module.exports.DASHBOARD_BOX_TYPE = DASHBOARD_BOX_TYPE;
module.exports.DASHBOARD_BOX_TYPE_LIST = DASHBOARD_BOX_TYPE_LIST;
module.exports.DASHBOARD_WIDTH = DASHBOARD_WIDTH;
module.exports.DASHBOARD_WIDTH_LIST = DASHBOARD_WIDTH_LIST;
module.exports.DASHBOARD_SECTION_MOBILE_ORDER = DASHBOARD_SECTION_MOBILE_ORDER;
module.exports.DASHBOARD_SECTION_MOBILE_ORDER_LIST = DASHBOARD_SECTION_MOBILE_ORDER_LIST;
module.exports.DASHBOARD_BACKGROUND_SCENE = DASHBOARD_BACKGROUND_SCENE;
module.exports.DASHBOARD_BACKGROUND_SCENE_LIST = DASHBOARD_BACKGROUND_SCENE_LIST;
module.exports.DASHBOARD_BOX_MAX_ITEMS = DASHBOARD_BOX_MAX_ITEMS;

module.exports.ERROR_MESSAGES = ERROR_MESSAGES;
module.exports.DEVICE_SET_VALUE_ERROR_CAUSES = DEVICE_SET_VALUE_ERROR_CAUSES;

module.exports.WEATHER_UNITS = WEATHER_UNITS;

module.exports.DEVICE_FEATURE_STATE_AGGREGATE_TYPES = DEVICE_FEATURE_STATE_AGGREGATE_TYPES;
module.exports.DEVICE_FEATURE_STATE_AGGREGATE_TYPES_LIST = DEVICE_FEATURE_STATE_AGGREGATE_TYPES_LIST;
module.exports.DEVICE_FEATURE_STATE_COLUMNS = DEVICE_FEATURE_STATE_COLUMNS;
module.exports.DEFAULT_AGGREGATES_POLICY_IN_DAYS = DEFAULT_AGGREGATES_POLICY_IN_DAYS;

module.exports.SYSTEM_UPGRADE_ERROR_CODES = SYSTEM_UPGRADE_ERROR_CODES;

module.exports.JOB_TYPES = JOB_TYPES;
module.exports.JOB_TYPES_LIST = JOB_TYPES_LIST;
module.exports.JOB_STATUS = JOB_STATUS;
module.exports.JOB_STATUS_LIST = JOB_STATUS_LIST;
module.exports.JOB_ERROR_TYPES = JOB_ERROR_TYPES;
module.exports.JOB_ERROR_TYPES_LIST = JOB_ERROR_TYPES_LIST;

module.exports.DEFAULT_VALUE_HUMIDITY = DEFAULT_VALUE_HUMIDITY;
module.exports.DEFAULT_VALUE_TEMPERATURE = DEFAULT_VALUE_TEMPERATURE;

module.exports.ALARM_MODES = ALARM_MODES;
module.exports.ALARM_MODES_LIST = ALARM_MODES_LIST;

module.exports.AI_CHAT_TOOL_CATEGORIES = AI_CHAT_TOOL_CATEGORIES;
module.exports.AI_CHAT_TOOL_CATEGORIES_LIST = AI_CHAT_TOOL_CATEGORIES_LIST;
module.exports.AI_CHAT_PURPOSES = AI_CHAT_PURPOSES;
module.exports.AI_GENERATED_SCENE_TAG = AI_GENERATED_SCENE_TAG;

module.exports.MUSIC_PLAYBACK_STATE = MUSIC_PLAYBACK_STATE;
module.exports.MUSIC_REPEAT_MODE = MUSIC_REPEAT_MODE;
module.exports.MUSIC_MEDIA_TYPES = MUSIC_MEDIA_TYPES;
module.exports.MUSIC_PLAY_MODES = MUSIC_PLAY_MODES;
module.exports.MUSIC_STRING_FEATURE_TYPES = MUSIC_STRING_FEATURE_TYPES;
module.exports.MAX_MUSIC_TEXT_LENGTH = MAX_MUSIC_TEXT_LENGTH;
module.exports.MUSIC_ARTWORK_KEY_REGEX = MUSIC_ARTWORK_KEY_REGEX;
module.exports.OPENING_SENSOR_STATE = OPENING_SENSOR_STATE;

module.exports.ENERGY_CONTRACT_TYPES = ENERGY_CONTRACT_TYPES;
module.exports.ENERGY_CONTRACT_TYPES_LIST = ENERGY_CONTRACT_TYPES_LIST;
module.exports.ENERGY_PRICE_TYPES = ENERGY_PRICE_TYPES;
module.exports.ENERGY_PRICE_TYPES_LIST = ENERGY_PRICE_TYPES_LIST;
module.exports.ENERGY_PRICE_DAY_TYPES = ENERGY_PRICE_DAY_TYPES;
module.exports.ENERGY_PRICE_DAY_TYPES_LIST = ENERGY_PRICE_DAY_TYPES_LIST;
module.exports.ENERGY_CONTRACT_PROVIDER_KINDS = ENERGY_CONTRACT_PROVIDER_KINDS;
module.exports.ENERGY_CONTRACT_PROVIDER_KINDS_LIST = ENERGY_CONTRACT_PROVIDER_KINDS_LIST;
module.exports.ENERGY_CONTRACT_PRICING_MODES = ENERGY_CONTRACT_PRICING_MODES;
module.exports.ENERGY_CONTRACT_PRICING_MODES_LIST = ENERGY_CONTRACT_PRICING_MODES_LIST;
module.exports.ENERGY_CONTRACT_STATUS = ENERGY_CONTRACT_STATUS;
module.exports.ENERGY_CONTRACT_ENERGY_TYPES = ENERGY_CONTRACT_ENERGY_TYPES;
module.exports.ENERGY_CONTRACT_ENERGY_TYPES_LIST = ENERGY_CONTRACT_ENERGY_TYPES_LIST;
module.exports.ENERGY_CONTRACT_DIRECTIONS = ENERGY_CONTRACT_DIRECTIONS;
module.exports.ENERGY_CONTRACT_DIRECTIONS_LIST = ENERGY_CONTRACT_DIRECTIONS_LIST;
module.exports.ENERGY_CONTRACT_POWER_UNITS = ENERGY_CONTRACT_POWER_UNITS;
module.exports.ENERGY_CONTRACT_POWER_UNITS_LIST = ENERGY_CONTRACT_POWER_UNITS_LIST;
module.exports.TARIFF_CALENDAR_GRANULARITIES = TARIFF_CALENDAR_GRANULARITIES;
module.exports.TARIFF_CALENDAR_GRANULARITIES_LIST = TARIFF_CALENDAR_GRANULARITIES_LIST;

module.exports.LEVEL_MATTER_STATE = LEVEL_MATTER_STATE;

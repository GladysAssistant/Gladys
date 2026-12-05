const db = require('../../models');

// The table has no index: bounded on both sides, like the aggregate queries, DuckDB only reads the row
// groups of the window instead of the whole history of the instance.
const LAST_STATE_IN_WINDOW_QUERY = `
  SELECT
    value
  FROM
    t_device_feature_state
  WHERE
    device_feature_id = ?
    AND created_at > ?
    AND created_at <= ?
  ORDER BY
    created_at DESC
  LIMIT 1;
`;

const LAST_STATE_BEFORE_QUERY = `
  SELECT
    value
  FROM
    t_device_feature_state
  WHERE
    device_feature_id = ?
    AND created_at <= ?
  ORDER BY
    created_at DESC
  LIMIT 1;
`;

// How far back the value in force is looked for first. A feature whose last change is older is read
// from RAM when it has not changed since; the whole history is only read when it changed in the
// period after more than this without any change.
const LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * @description Convert a date coming from the DB or the state manager into a timestamp.
 * @param {Date|string|null|undefined} date - The date.
 * @returns {number|null} The timestamp in milliseconds, or null when there is no valid date.
 * @example
 * toTimestamp('2026-11-18T10:00:00.000Z');
 */
function toTimestamp(date) {
  if (date === null || date === undefined) {
    return null;
  }
  const timestamp = new Date(date).getTime();
  return Number.isNaN(timestamp) ? null : timestamp;
}

/**
 * @description Tell whether a value in force is worth returning for a feature. Only something that is set
 * (a setpoint, a mode, a switch: read_only false) stays valid until someone changes it. A measure or a
 * sensor (read_only true) is left out, including on a timeline: a door sensor silent for weeks (empty
 * battery, out of range) is not a state held since then. A feature that keeps no history is left out too:
 * nothing of it is in the database, while its last value is still in RAM.
 * @param {object} deviceFeature - The device feature.
 * @returns {boolean} True when the value in force is returned.
 * @example
 * isSetAndRecorded({ read_only: false }); // true
 */
function isSetAndRecorded(deviceFeature) {
  return deviceFeature.read_only === false && deviceFeature.keep_history !== false;
}

/**
 * @description Get the value of a feature in force at a given time: the last state recorded at or before it.
 * When the feature has not changed since that time, it is the last value kept in RAM, without any query.
 * Otherwise the last week before that time is read first, and the whole history only when nothing was
 * recorded during it.
 * @param {object} deviceFeature - The device feature.
 * @param {Date} date - The real time.
 * @param {Date} dateForQuery - The same time, shifted the way the aggregate queries expect it.
 * @returns {Promise<number|null>} The value, or null when nothing was recorded before.
 * @example
 * await getValueInForceAt(deviceFeature, date, dateForQuery);
 */
async function getValueInForceAt(deviceFeature, date, dateForQuery) {
  const lastValueChanged = toTimestamp(deviceFeature.last_value_changed);
  if (
    lastValueChanged !== null &&
    lastValueChanged <= date.getTime() &&
    deviceFeature.last_value !== null &&
    deviceFeature.last_value !== undefined
  ) {
    return deviceFeature.last_value;
  }
  const lookbackStart = new Date(dateForQuery.getTime() - LOOKBACK_MS);
  let rows = await db.duckDbReadConnectionAllAsync(
    LAST_STATE_IN_WINDOW_QUERY,
    deviceFeature.id,
    lookbackStart,
    dateForQuery,
  );
  if (rows.length === 0) {
    rows = await db.duckDbReadConnectionAllAsync(LAST_STATE_BEFORE_QUERY, deviceFeature.id, lookbackStart);
  }
  return rows.length > 0 ? rows[0].value : null;
}

/**
 * @description Get the values in force at the bounds of a period, returned next to the recorded values
 * (never inside them) so that a chart can show a value that is set and does not move, such as a setpoint
 * left as it is for days: the chart box draws the hold itself.
 * - value_at_start: the value in force at the start of the period.
 * - value_at_end: the last state recorded at the end of the period (the last aggregated point is an average),
 *   only when asked for (line charts; a timeline already carries its last segment to the end).
 * Both are null for a feature that is not set or keeps no history, and when nothing was recorded.
 * @param {object} params - Parameters.
 * @param {object} params.deviceFeature - The device feature.
 * @param {Array} params.values - The recorded values of the period, ordered by date.
 * @param {Date} params.startDate - Real start of the period.
 * @param {Date} params.endDate - Real end of the period.
 * @param {Date} params.startDateForQuery - Start of the period, shifted the way the aggregate queries expect it.
 * @param {Date} params.endDateForQuery - End of the period, shifted the way the aggregate queries expect it.
 * @param {boolean} params.withEnd - Whether value_at_end is wanted.
 * @returns {Promise<{value_at_start: (number|null), value_at_end: (number|null)}>} The values in force.
 * @example
 * await getValuesInForce({ deviceFeature, values, ...period, withEnd: true });
 */
async function getValuesInForce({
  deviceFeature,
  values,
  startDate,
  endDate,
  startDateForQuery,
  endDateForQuery,
  withEnd,
}) {
  if (!isSetAndRecorded(deviceFeature)) {
    return { value_at_start: null, value_at_end: null };
  }
  const valueAtStart = await getValueInForceAt(deviceFeature, startDate, startDateForQuery);
  if (!withEnd) {
    return { value_at_start: valueAtStart, value_at_end: null };
  }
  // Nothing recorded in the period: the value in force at its end is the one at its start.
  const valueAtEnd =
    values.length === 0 ? valueAtStart : await getValueInForceAt(deviceFeature, endDate, endDateForQuery);
  return { value_at_start: valueAtStart, value_at_end: valueAtEnd };
}

module.exports = {
  getValuesInForce,
};

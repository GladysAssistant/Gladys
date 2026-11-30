// The API returns what was recorded in `values`, and next to it the value in force at the bounds of the
// period (`value_at_start`, `value_at_end`), for a feature that is set (a setpoint, a mode, a switch).
// Drawing that value held over the period is a decision of this box: the helpers below build the points
// it draws, without ever changing a recorded value.

// The box rounds every point to the second: a hold closer to the change would land on the same x.
const HOLD_OFFSET_MS = 1000;

// A sum or a count adds recorded states: a value held is not one, so nothing is added for them.
const AGGREGATES_WITHOUT_HOLD = ['sum', 'count'];

const toTimestamp = date => new Date(date).getTime();

const heldPoint = (timestamp, value) => ({
  created_at: new Date(timestamp),
  value,
  min_value: value,
  max_value: value
});

const isKnown = value => value !== null && value !== undefined;

/**
 * Points of a line chart: the recorded values, with the value in force held from the start of the period
 * until one second before the first recorded state (so that the line steps at the change rather than
 * ramping over hours), and the last recorded state held until the end of the period (the last recorded
 * point is an average).
 * @param {object} feature - One feature of the API response.
 * @param {object} options - The period drawn, and how a point is read.
 * @param {number} options.periodStart - Start of the period drawn, in ms.
 * @param {number} options.periodEnd - End of the period drawn, in ms.
 * @param {string} options.aggregateFunction - The aggregate function of the box.
 * @param {Function} options.displayedValue - Reads the value drawn for a point.
 * @returns {Array} The points to draw.
 */
export const lineValuesWithValuesInForce = (feature, { periodStart, periodEnd, aggregateFunction, displayedValue }) => {
  const { values, value_at_start: valueAtStart, value_at_end: valueAtEnd } = feature;
  if (AGGREGATES_WITHOUT_HOLD.includes(aggregateFunction)) {
    return values;
  }
  const points = [...values];
  if (isKnown(valueAtStart)) {
    if (values.length > 0) {
      const holdTime = toTimestamp(values[0].created_at) - HOLD_OFFSET_MS;
      if (holdTime > periodStart && displayedValue(values[0]) !== valueAtStart) {
        points.unshift(heldPoint(holdTime, valueAtStart));
      }
    }
    points.unshift(heldPoint(periodStart, valueAtStart));
  }
  if (points.length > 0 && isKnown(valueAtEnd) && periodEnd > toTimestamp(points[points.length - 1].created_at)) {
    points.push(heldPoint(periodEnd, valueAtEnd));
  }
  return points;
};

/**
 * Segments of a timeline: the recorded changes, with the state in force at the start of the period. The
 * first segment is drawn from the start of the period when it is the same state, or a segment of the state
 * in force is drawn before it. The last segment is left open, as the box already carries it to the end.
 * @param {object} feature - One feature of the API response.
 * @param {number} periodStart - Start of the period drawn, in ms.
 * @returns {Array} The segments to draw.
 */
export const timelineValuesWithStateInForce = (feature, periodStart) => {
  const { values, value_at_start: valueAtStart } = feature;
  if (!isKnown(valueAtStart)) {
    return values;
  }
  const start = new Date(periodStart);
  if (values.length === 0) {
    return [{ value: valueAtStart, created_at: start, end_time: null }];
  }
  const [first, ...others] = values;
  if (first.value === valueAtStart) {
    return [{ ...first, created_at: start }, ...others];
  }
  return [{ value: valueAtStart, created_at: start, end_time: first.created_at }, ...values];
};

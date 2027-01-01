// How long after a write the setpoint it replaced is still taken for a late
// report of the device, and not for a change made on it. Late reports come about
// half a second after the write; a longer delay would swallow real changes, which
// the widget, the scenes and the API make on the device too.
const LATE_REPORT_DELAY_MS = 3 * 1000;

// The setpoints the last writes replaced and when they were written, by selector,
// next to the marks of the setpoints this service wrote (`selfWrittenSetpoints`).
const replacedSetpoints = new WeakMap();

const isRecent = (record) => Date.now() - record.writtenAt < LATE_REPORT_DELAY_MS;

/**
 * @description Remember the setpoint a write is about to replace on a real thermostat.
 *
 * Noted by the write itself, never by a report: the reports that follow a write
 * can repeat, and must not extend the delay. Two writes can follow each other
 * before the late report of the first one: each keeps its own record.
 * @param {Map<string, number>} selfWritten - Marks of the setpoints this service wrote.
 * @param {string} selector - Selector of the setpoint feature.
 * @param {number} value - The setpoint being replaced.
 * @returns {object} The record of this write, to forget it if the write fails.
 * @example
 * noteReplacedSetpoint(handler.selfWrittenSetpoints, 'netatmo-setpoint', 16.5);
 */
function noteReplacedSetpoint(selfWritten, selector, value) {
  if (!replacedSetpoints.has(selfWritten)) {
    replacedSetpoints.set(selfWritten, new Map());
  }
  const bySelector = replacedSetpoints.get(selfWritten);
  const record = { value, writtenAt: Date.now() };
  bySelector.set(selector, [...(bySelector.get(selector) || []).filter(isRecent), record]);
  return record;
}

/**
 * @description Forget the setpoint a failed write did not replace: no late report
 * will come, and the record would swallow a real change back to that value.
 * @param {Map<string, number>} selfWritten - Marks of the setpoints this service wrote.
 * @param {string} selector - Selector of the setpoint feature.
 * @param {object} record - What `noteReplacedSetpoint` returned for this write.
 * @example
 * forgetReplacedSetpoint(handler.selfWrittenSetpoints, 'netatmo-setpoint', record);
 */
function forgetReplacedSetpoint(selfWritten, selector, record) {
  const bySelector = replacedSetpoints.get(selfWritten);
  // A change made on the device while the write was failing has forgotten them all.
  bySelector.set(
    selector,
    (bySelector.get(selector) || []).filter((other) => other !== record),
  );
}

/**
 * @description Forget every setpoint replaced on a feature, once a real change is
 * accepted on it: going back to one of them step by step is a change as well.
 * @param {Map<string, number>} selfWritten - Marks of the setpoints this service wrote.
 * @param {string} selector - Selector of the setpoint feature.
 * @example
 * forgetAllReplacedSetpoints(handler.selfWrittenSetpoints, 'netatmo-setpoint');
 */
function forgetAllReplacedSetpoints(selfWritten, selector) {
  const bySelector = replacedSetpoints.get(selfWritten);
  if (bySelector) {
    bySelector.delete(selector);
  }
}

/**
 * @description Whether a reported setpoint is one a recent write replaced.
 *
 * Zigbee2MQTT announces a write before the device confirms it, and the device
 * may still send its previous setpoint half a second later. Held as a change
 * made on the device, it suspended the schedule that had just written the new one.
 * @param {Map<string, number>} selfWritten - Marks of the setpoints this service wrote.
 * @param {string} selector - Selector of the setpoint feature.
 * @param {number} value - The setpoint reported.
 * @returns {boolean} True when the report is a late one.
 * @example
 * isLateReport(handler.selfWrittenSetpoints, 'netatmo-setpoint', 16.5);
 */
function isLateReport(selfWritten, selector, value) {
  const bySelector = replacedSetpoints.get(selfWritten);
  const records = (bySelector && bySelector.get(selector)) || [];
  return records.some((record) => record.value === value && isRecent(record));
}

module.exports = {
  noteReplacedSetpoint,
  forgetReplacedSetpoint,
  forgetAllReplacedSetpoints,
  isLateReport,
};

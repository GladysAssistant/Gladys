// How long after a write the setpoint it replaced is still taken for a late
// report of the device, and not for a change made on it.
const LATE_REPORT_DELAY_MS = 10 * 1000;

// The setpoint each write replaced and when it was written, by selector, next to
// the marks of the setpoints this service wrote (`selfWrittenSetpoints`).
const replacedSetpoints = new WeakMap();

/**
 * @description Remember the setpoint a write is about to replace on a real thermostat.
 *
 * Noted by the write itself, never by a report: the reports that follow a write
 * can repeat, and must not extend the delay.
 * @param {Map<string, number>} selfWritten - Marks of the setpoints this service wrote.
 * @param {string} selector - Selector of the setpoint feature.
 * @param {number} value - The setpoint being replaced.
 * @example
 * noteReplacedSetpoint(handler.selfWrittenSetpoints, 'netatmo-setpoint', 16.5);
 */
function noteReplacedSetpoint(selfWritten, selector, value) {
  if (!replacedSetpoints.has(selfWritten)) {
    replacedSetpoints.set(selfWritten, new Map());
  }
  replacedSetpoints.get(selfWritten).set(selector, { value, writtenAt: Date.now() });
}

/**
 * @description Whether a reported setpoint is the one a write just replaced.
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
  const replaced = bySelector && bySelector.get(selector);
  return Boolean(replaced) && replaced.value === value && Date.now() - replaced.writtenAt < LATE_REPORT_DELAY_MS;
}

module.exports = {
  noteReplacedSetpoint,
  isLateReport,
};

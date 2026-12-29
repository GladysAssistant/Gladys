const logger = require('../../../utils/logger');
const { THERMOSTAT_TYPES } = require('../../../utils/thermostatConstants');
const { getDeviceConfig, getFeatureBySelector, isExternal } = require('./thermostat.deviceConfig');
const { actuateSwitch, applySchedules } = require('./thermostat.applySchedules');

/**
 * @description Whether a thermostat switches a feature. Only the params its type
 * actually drives count: a power left behind on a virtual thermostat switches
 * nothing, and would keep a released relay closed for ever.
 * @param {object} device - Thermostat device.
 * @param {string} selector - Selector of the switch.
 * @returns {boolean} True when the thermostat switches it.
 * @example
 * drivesSwitch(device, 'stove-relay');
 */
function drivesSwitch(device, selector) {
  const config = getDeviceConfig(device);
  if (!config) {
    return false;
  }
  if (isExternal(config)) {
    return config.relay_feature === selector || config.power_feature === selector;
  }
  return (
    config.thermostat_type === THERMOSTAT_TYPES.VIRTUAL &&
    !config.pilot_wire_feature &&
    config.switch_feature === selector
  );
}

/**
 * @description Forget a released relay, unless it was released again since: the
 * newer release waits for passes this one knows nothing of.
 * @param {Map<string, Array>} releasedRelays - The relays still to open.
 * @param {string} selector - Selector of the relay.
 * @param {Array} passes - The release being processed.
 * @returns {undefined}
 * @example
 * forgetRelease(this.releasedRelays, 'stove-relay', passes);
 */
function forgetRelease(releasedRelays, selector, passes) {
  if (releasedRelays.get(selector) === passes) {
    releasedRelays.delete(selector);
  }
}

/**
 * @description Open the relays released by their thermostat (A.0.4), and forget
 * each one once it is open. A failed write is tried again after the next
 * regulation pass: no thermostat is left to do it.
 *
 * A pass already running when the relay was released still holds the former
 * settings, and may close it again. The relay is then opened once more when that
 * pass ends.
 *
 * It is written off whatever state it reads: switched on just before, a Zigbee
 * relay still reads off until its report comes back.
 * @returns {Promise<void>}
 * @example
 * await openReleasedRelays.call(this);
 */
async function openReleasedRelays() {
  if (this.releasedRelays.size === 0) {
    return;
  }
  try {
    const devices = (await this.gladys.device.get({ service: 'thermostat' })) || [];
    await Promise.all(
      [...this.releasedRelays].map(async ([selector, passes]) => {
        // Taken back since, by this thermostat or another one, or gone.
        if (
          devices.some((device) => drivesSwitch(device, selector)) ||
          !(await getFeatureBySelector(this.gladys, selector))
        ) {
          forgetRelease(this.releasedRelays, selector, passes);
          return;
        }
        const waiting = passes.some((pass) => this.runningPasses.has(pass));
        const opened = await actuateSwitch(
          this.gladys,
          selector,
          false,
          'relay released',
          this.selfWrittenPowers,
          true,
        );
        if (opened && !waiting) {
          forgetRelease(this.releasedRelays, selector, passes);
        }
      }),
    );
  } catch (e) {
    logger.warn(`Thermostat: could not open a released relay, retried after the next pass: ${e.message}`);
  }
}

/**
 * @description Let go of the heating relay of a thermostat deleted, or saved
 * without it (A.0.4): nothing regulates it from then on, and a stove left on
 * would heat without end. Called once the change is in the database.
 * @param {object} previous - The thermostat as it was.
 * @returns {Promise<void>}
 * @example
 * await releaseHeatingRelay.call(this, device);
 */
async function releaseHeatingRelay(previous) {
  const config = getDeviceConfig(previous);
  if (!isExternal(config) || !config.relay_feature) {
    return;
  }
  this.releasedRelays.set(config.relay_feature, [...this.runningPasses]);
  await openReleasedRelays.call(this);
}

/**
 * @description Run a regulation pass, then open the relays released meanwhile.
 * @returns {Promise<void>}
 * @example
 * await thermostatHandler.applySchedules();
 */
async function runRegulationPass() {
  const pass = {};
  this.runningPasses.add(pass);
  try {
    await applySchedules.call(this);
  } finally {
    this.runningPasses.delete(pass);
  }
  await openReleasedRelays.call(this);
}

module.exports = { drivesSwitch, openReleasedRelays, releaseHeatingRelay, runRegulationPass };

const logger = require('../../../utils/logger');
const {
  DEVICE_FEATURE_TYPES,
  PILOT_WIRE_MODE,
  THERMOSTAT_MODE,
  THERMOSTAT_PRESET,
} = require('../../../utils/constants');
const {
  getThermostatFeature,
  stopExternalThermostat,
  findOpenWindow,
  drivePilotWire,
  getSetpointForPreset,
  presetForPilotWireOrder,
  convertSetpointToFeatureUnit,
  thermostatUnitOf,
} = require('./thermostat.applySchedules');
const { buildParamsConfig, getFeatureBySelector, getRunningMode, isExternal } = require('./thermostat.deviceConfig');
const { holdExpiry, nextPointTimestamp } = require('./thermostat.setValue');
const {
  getFeature,
  getManualHold,
  getPreset,
  isStopped,
  setManualHold,
  clearManualHold,
  isRemoteStop,
  isModuleStop,
  presetValue,
  REMOTE_STOP_UNTIL_PARAM,
  REMOTE_STOP_NO_END,
  MODULE_STOP_PARAM,
} = require('./thermostat.state');
const {
  externalUnits,
  devicesAside,
  inTurn,
  inThermostatTurn,
  setDevicesAside,
  takeDevicesBack,
} = require('./thermostat.units');
const { getScheduleOfDevice } = require('./thermostat.scheduleDevice');
const { programmeKeepsOff } = require('./thermostat.offPoint');
const { pointInForce } = require('./thermostat.getSchedules');

/**
 * @description Invalidate the caches derived from this service's devices: the
 * window-sensor selectors and the runtime feature keys. Called whenever a
 * thermostat device is created, updated or deleted — the only moments where the
 * set of owned features can change — so the next read rebuilds them.
 * @returns {undefined}
 * @example
 * thermostatHandler.invalidateDeviceCaches();
 */
function invalidateDeviceCaches() {
  this.windowSelectorsCache = null;
  this.targetSelectorsCache = null;
  this.powerSelectorsCache = null;
  this.selectorsLookup = null;
}

/**
 * @description Called after a thermostat device is updated. A device saved
 * through the generic device route can carry new THERMOSTAT_WINDOW_FEATURE sensors,
 * and the cached selectors would keep pointing at the previous sensor until the
 * next create or delete: the immediate cut-off on window opening would ignore
 * the new sensor entirely (the minute loop re-reads the params on every tick and
 * is not affected).
 *
 * The setpoint references are seeded again for the same reason: a target
 * re-pointed — in the edit form, or by a device migration — has none, and the
 * first turn of the new appliance's dial would only establish one, leaving the
 * next pass to write the scheduled setpoint back over it.
 * @returns {Promise<void>}
 * @example
 * await thermostatHandler.postUpdate();
 */
async function postUpdate() {
  this.invalidateDeviceCaches();
  await this.primeObservedSetpoints();
}

/**
 * @description Read the features the thermostats watch and drive.
 * @param {object} gladys - Gladys instance.
 * @returns {Promise<object>} The selectors of the windows, the setpoints and the powers.
 * @example
 * const { selectors, targets, powers } = await readSelectors(gladys);
 */
async function readSelectors(gladys) {
  const devices = await gladys.device.get({ service: 'thermostat' });
  const selectors = new Set();
  // The setpoints and the powers of the external thermostats are collected in
  // the same pass: every set answers a NEW_STATE, which fires for every feature
  // in the house, so another query here would add to the cost of every state change.
  // The orders of the pilot-wire heaters join the setpoints: a module has a button
  // of its own, and an order changed there is held like a turn of a real
  // thermostat's dial.
  const targets = new Set();
  const powers = new Set();
  (devices || []).forEach((device) => {
    const config = buildParamsConfig(device);
    if (config) {
      config.window_features.forEach((selector) => selectors.add(selector));
    }
    if (config) {
      config.pilot_wire_features.forEach((selector) => targets.add(selector));
      // One real device or several (A.0.5): each has its own dial and remote.
      externalUnits(config).forEach((unit) => {
        if (unit.target_feature) {
          targets.add(unit.target_feature);
        }
        if (unit.power_feature) {
          powers.add(unit.power_feature);
        }
      });
    }
  });
  return { selectors, targets, powers };
}

/**
 * @description The set of window-sensor selectors configured on the thermostats.
 * EVENTS.DEVICE.NEW_STATE fires for every feature in the house, so without this
 * cache every binary sensor reaching 0 would trigger a device query. The reports
 * that arrive during that query share it.
 * @returns {Promise<Set<string>>} Configured window selectors.
 * @example
 * const selectors = await thermostatHandler.getWindowSelectors();
 */
async function getWindowSelectors() {
  if (this.windowSelectorsCache && this.targetSelectorsCache && this.powerSelectorsCache) {
    return this.windowSelectorsCache;
  }
  if (!this.selectorsLookup) {
    this.selectorsLookup = readSelectors(this.gladys);
  }
  const lookup = this.selectorsLookup;
  try {
    const { selectors, targets, powers } = await lookup;
    this.windowSelectorsCache = selectors;
    this.targetSelectorsCache = targets;
    this.powerSelectorsCache = powers;
    return selectors;
  } finally {
    // One invalidated meanwhile was already forgotten, and maybe replaced.
    if (this.selectorsLookup === lookup) {
      this.selectorsLookup = null;
    }
  }
}

/**
 * @description The set of setpoint selectors of the external thermostats.
 * Same reasoning as `getWindowSelectors`: EVENTS.DEVICE.NEW_STATE fires for
 * every feature in the house, so without this cache every state change would
 * trigger a device query.
 * @returns {Promise<Set<string>>} Configured external target selectors.
 * @example
 * const selectors = await thermostatHandler.getTargetSelectors();
 */
async function getTargetSelectors() {
  if (!this.targetSelectorsCache) {
    // Both caches are filled by the same pass over the devices.
    await getWindowSelectors.call(this);
  }
  return this.targetSelectorsCache;
}

/**
 * @description The set of power selectors of the external thermostats, for the
 * same reason as `getTargetSelectors`.
 * @returns {Promise<Set<string>>} Configured power selectors.
 * @example
 * const selectors = await thermostatHandler.getPowerSelectors();
 */
async function getPowerSelectors() {
  if (!this.powerSelectorsCache) {
    // Every cache is filled by the same pass over the devices.
    await getWindowSelectors.call(this);
  }
  return this.powerSelectorsCache;
}

/**
 * @description Seed the observed values of some selectors from their stored
 * `last_value`, and forget the marks of the selectors no thermostat drives any more.
 * @param {object} gladys - Gladys instance.
 * @param {Set<string>} selectors - The selectors driven now.
 * @param {Map<string, number>} observed - The last value observed on each selector.
 * @param {Map<string, number>} selfWritten - The last value this service wrote on each selector.
 * @param {boolean} [seed] - False to only forget the marks, and seed nothing.
 * @returns {Promise<void>}
 * @example
 * await seedObservedValues(gladys, targetSelectors, observedSetpoints, selfWrittenSetpoints);
 */
async function seedObservedValues(gladys, selectors, observed, selfWritten, seed = true) {
  // A selector no thermostat drives any more has nothing left to compare
  // against, and its marks would only accumulate.
  [...observed.keys()]
    .filter((selector) => !selectors.has(selector))
    .forEach((selector) => {
      observed.delete(selector);
      selfWritten.delete(selector);
    });
  if (!seed) {
    return;
  }
  await Promise.all(
    [...selectors].map(async (selector) => {
      // A thermostat driven since the service started already has a reference,
      // which is fresher than the database's.
      if (observed.has(selector)) {
        return;
      }
      const owner = await getFeatureBySelector(gladys, selector);
      const lastValue = owner ? owner.feature.last_value : null;
      // A feature that never reported has no reference to offer: the first
      // report will establish it. Nor does one that reported while it was being
      // read: that report is fresher than the database's value.
      if (lastValue !== null && lastValue !== undefined && !observed.has(selector)) {
        observed.set(selector, lastValue);
      }
    }),
  );
}

/**
 * @description Seed the observed setpoints and powers from what the database already knows,
 * before any report can arrive.
 *
 * A hold is armed on a value that differs from the previous report, and both
 * marks this service keeps live in memory: they are empty on a start. Treating
 * an absent reference as "record this one and arm nothing" lost the first
 * genuine change after every restart — and lost it *permanently* on a device
 * that only reports its changes, as Zigbee ones do, since no further report
 * would ever come to establish the reference.
 *
 * The setpoint feature's own `last_value` is exactly the missing reference: it
 * is what Gladys last knew the device to be at. Seeding from it keeps both
 * restart cases covered — an appliance still at the scheduled value reports that
 * same value and arms nothing, and one left on an older value while Gladys was
 * down reports the value the database also holds, so nothing is held and the
 * minute loop writes the scheduled setpoint back. A change made *during* the
 * downtime does differ from the stored value and is adopted as a hold, which is
 * the right answer: nobody else asked for it.
 *
 * Seeded here rather than read when a report arrives: `device.saveState`
 * persists that report on the same event, so a read from the listener races the
 * write and may come back already carrying the new value.
 *
 * The power of an air conditioner is not seeded, only pruned: its first report
 * after a start establishes the reference. A whole house losing power restarts
 * Gladys and the unit together, and the unit comes back off: compared with the
 * stored `1`, that report read as the unit switched off from its remote, and
 * stopped the heating. Missing a remote press made while Gladys was down costs
 * one pass powering the unit on again; that stop cost the heating. A unit set
 * aside (A.0.5) is the exception: it is known to be off, and without that
 * reference the press switching it on again was lost, and undone by the next pass.
 * @returns {Promise<void>}
 * @example
 * await thermostatHandler.primeObservedSetpoints();
 */
async function primeObservedSetpoints() {
  try {
    const targetSelectors = await getTargetSelectors.call(this);
    const powerSelectors = await getPowerSelectors.call(this);
    await seedObservedValues(this.gladys, targetSelectors, this.observedSetpoints, this.selfWrittenSetpoints);
    await seedObservedValues(this.gladys, powerSelectors, this.observedPowers, this.selfWrittenPowers, false);
    const devices = await this.gladys.device.get({ service: 'thermostat' });
    devices.forEach((device) => {
      const config = buildParamsConfig(device);
      if (!config || !isExternal(config)) {
        return;
      }
      const aside = devicesAside(device, config);
      externalUnits(config)
        .filter((unit) => aside.has(unit.target_feature) && !this.observedPowers.has(unit.power_feature))
        .forEach((unit) => this.observedPowers.set(unit.power_feature, 0));
    });
  } catch (e) {
    // Never block the service from starting: without a reference the listener
    // simply establishes one on the first report, which is the previous
    // behaviour rather than a failure.
    logger.warn(`Thermostat: could not prime the observed setpoints: ${e.message}`);
  }
}

/**
 * @description Take an order changed on a pilot-wire module itself — its
 * button, the vendor app, its own scene (C.1.1).
 *
 * The change is a decision by whoever made it, and the loop would undo it at the
 * next pass. It is applied as if that preset had been picked in the widget,
 * through the same write path: the preset is saved and a hold is armed on its
 * setpoint. Holding the setpoint alone was not enough — with eco and comfort at
 * the same temperature the loop could not tell which order was pressed, and a
 * preset picked earlier by hand would have won over the module. Off has no
 * preset: pressed on the module it stops the thermostat, exactly like the
 * widget's stop button.
 *
 * Another order pressed on a thermostat stopped from the module starts it
 * again, on that preset: the module's button is how the heater is switched on
 * in the room, and writing OFF back over it left only the Gladys widget able to
 * start it — with nothing on the module to say why. A stop made from Gladys is
 * not lifted that way: a module that reboots and reports comfort, or a vendor
 * programme left on, would otherwise start a heater someone stopped from the
 * widget. OFF is written back over the order instead. Nothing but off is taken
 * while a window is open: it outranks a press, so frost protection — off on a
 * stopped heater — is written over the order at once, and a hold armed behind
 * it would resurface later as a manual mode nobody remembers.
 *
 * On a thermostat driving several modules (A.0.5), an order pressed on one is
 * the thermostat's, and the pass sends it to the others — but off only sets that
 * module aside, until it is pressed again or the programme's next point. The
 * last one still on stops the thermostat, as a single module does.
 * @param {object} thermostat - The thermostat device.
 * @param {object} config - Its params config.
 * @param {number} order - The PILOT_WIRE_MODE value the module now carries.
 * @param {string} selector - The pilot-wire feature of the module.
 * @returns {Promise<void>}
 * @example
 * await onPilotWireOrderChanged.call(handler, device, config, PILOT_WIRE_MODE.ECO, 'heater-order');
 */
async function onPilotWireOrderChanged(thermostat, config, order, selector) {
  const stop = order === PILOT_WIRE_MODE.OFF;
  let device = thermostat;
  let takenBack = false;
  if (config.pilot_wire_features.length > 1 && !isStopped(device)) {
    if (stop) {
      const schedule = await getScheduleOfDevice(device.id);
      const until = schedule ? await nextPointTimestamp.call(this, schedule.transitions) : null;
      if (await setDevicesAside.call(this, device, [selector], until)) {
        logger.info(`Thermostat: ${selector} switched off from its module, the others of ${device.selector} go on`);
        // Off is what this service stands behind from now on: the next order
        // pressed must differ from it, not from the last one written.
        this.selfWrittenSetpoints.set(selector, PILOT_WIRE_MODE.OFF);
        return;
      }
    } else {
      const updated = await takeDevicesBack.call(this, device, [selector]);
      if (updated) {
        logger.info(`Thermostat: ${selector} switched on from its module, ${device.selector} drives it again`);
        device = updated;
        takenBack = true;
      }
    }
  }
  // The module already carries the order it was given: waiting for the next
  // pass would let it heat for up to a minute. The window's frost protection is
  // written back at once, marked as this service's own so its echo is not taken
  // for another press — or off, on a heater stopped already, as the pass does.
  // Off pressed is still a stop, taken below.
  // Only once the window has suspended the heating (THERMOSTAT_WINDOW_DELAY):
  // until then the press is taken, as the pass would regulate.
  if (
    !stop &&
    config.window_features.length > 0 &&
    (await findOpenWindow(this.gladys, config.window_features, config.window_delay, this.windowOpenedAt))
  ) {
    logger.info(`Thermostat: order ${order} pressed with the window open (${device.selector}), sending it back`);
    await drivePilotWire(
      this.gladys,
      device,
      config,
      'off',
      `window open, ${device.selector}`,
      this.selfWrittenSetpoints,
      isStopped(device) ? {} : { order: PILOT_WIRE_MODE.FROST_PROTECTION },
    );
    return;
  }
  const name = presetForPilotWireOrder(order, config);
  if (isStopped(device)) {
    // Off pressed on a heater already stopped changes nothing.
    if (stop) {
      return;
    }
    if (!isModuleStop(device)) {
      logger.info(
        `Thermostat: order ${order} reported by the module of ${device.selector}, stopped from Gladys, sending off back`,
      );
      this.triggerApplySchedules();
      return;
    }
    const presetFeature = getFeature(device, DEVICE_FEATURE_TYPES.THERMOSTAT.PRESET);
    const modeFeature = getFeature(device, DEVICE_FEATURE_TYPES.THERMOSTAT.MODE);
    if (!presetFeature || !modeFeature) {
      logger.warn(`Thermostat: order ${order} pressed on the module, but ${device.selector} cannot be started`);
      return;
    }
    logger.info(`Thermostat: order ${order} pressed on the module of stopped ${device.selector}, starting it`);
    // The preset first: the start triggers the regulation pass, which has to
    // find the preset pressed and its hold rather than the programme's point.
    await this.setValue(device, presetFeature, presetValue(name));
    await this.setValue(device, modeFeature, getRunningMode(config));
    return;
  }
  // Comfort -1 then comfort -2 is the same choice twice: re-taking it would only
  // push the hold's expiry forward.
  const hold = getManualHold(device);
  if (!stop && getPreset(device) === name && hold && hold.setpoint === getSetpointForPreset(name, config)) {
    // The module just taken back may not carry what the thermostat decided.
    if (takenBack) {
      this.triggerApplySchedules();
    }
    return;
  }
  const feature = getFeature(
    device,
    stop ? DEVICE_FEATURE_TYPES.THERMOSTAT.MODE : DEVICE_FEATURE_TYPES.THERMOSTAT.PRESET,
  );
  if (!feature) {
    logger.warn(`Thermostat: order ${order} changed on the module, but ${device.selector} cannot take it`);
    return;
  }
  logger.info(`Thermostat: order ${order} changed on the module for ${device.selector}, taking it`);
  await this.setValue(device, feature, stop ? THERMOSTAT_MODE.OFF : presetValue(name), true, true);
  // Marked after the write: a mode written clears the mark, whoever writes it.
  if (stop) {
    await this.gladys.device.setParam(device, MODULE_STOP_PARAM, 'true');
  }
}

/**
 * @description A setpoint reported by one of the real devices of a thermostat,
 * in the unit of the main one, which is what a hold is stored in (C.3).
 * @param {object} gladys - Gladys instance.
 * @param {object} config - The thermostat's config.
 * @param {string} selector - The setpoint feature that reported.
 * @param {number} value - The setpoint reported.
 * @returns {Promise<number|null>} The setpoint, in the unit of the main device,
 * or null when one of the two features cannot be read: a number held in an
 * unknown unit would be read in the wrong one.
 * @example
 * await inMainDeviceUnit(gladys, config, 'radiator-2-setpoint', 70); // 21
 */
async function inMainDeviceUnit(gladys, config, selector, value) {
  if (selector === config.target_feature) {
    return value;
  }
  const [reported, main] = await Promise.all([
    getFeatureBySelector(gladys, selector),
    getFeatureBySelector(gladys, config.target_feature),
  ]);
  return reported && main
    ? convertSetpointToFeatureUnit(value, thermostatUnitOf(reported.feature), main.feature.unit)
    : null;
}

// The changes that could not be followed, by map of observed values then by selector.
const unfollowed = new WeakMap();

/**
 * @description Record what a feature reports, and say whether it is a change:
 * a value that differs from the previous report, or the repeat of one that could
 * not be followed. A first report only establishes the reference.
 * @param {Map<string, number>} observed - The last value observed on each selector.
 * @param {string} selector - The feature that reported.
 * @param {number} value - What it reports.
 * @returns {boolean} True for a change.
 * @example
 * const changed = observeReport(this.observedPowers, 'ac-power', 0);
 */
function observeReport(observed, selector, value) {
  const previous = observed.get(selector);
  observed.set(selector, value);
  const pending = unfollowed.get(observed);
  const retry = pending !== undefined && pending.get(selector) === value;
  if (pending) {
    pending.delete(selector);
  }
  return previous !== undefined && (previous !== value || retry);
}

/**
 * @description Follow a change. When it cannot be, it is remembered: devices
 * repeat what they are at, and the next report of that value is followed. Kept
 * apart from the observed value, which stays what the device is at: put back to
 * the previous one, it hid the opposite change made right after.
 * @param {Map<string, number>} observed - The last value observed on each selector.
 * @param {string} selector - The feature that changed.
 * @param {number} value - What it changed to.
 * @param {Function} follow - What to do with the change.
 * @returns {Promise<void>}
 * @example
 * await followOrRemember(this.observedPowers, 'ac-power', 0, async () => {});
 */
async function followOrRemember(observed, selector, value, follow) {
  try {
    await follow();
  } catch (e) {
    if (!unfollowed.has(observed)) {
      unfollowed.set(observed, new Map());
    }
    unfollowed.get(observed).set(selector, value);
    throw e;
  }
}

/**
 * @description Hold a setpoint changed on the real thermostat itself.
 *
 * Only for external thermostats: a virtual one has no second source of truth,
 * since Gladys is the only writer of its setpoint. The write Gladys itself just
 * made comes back as the same event, so the value it wrote is remembered and
 * that single echo is ignored — otherwise every scheduled write would arm a
 * manual hold and the schedule would never apply again.
 * @param {string} changedSelector - Selector of the feature that changed.
 * @param {number} newValue - The value it changed to.
 * @returns {Promise<void>}
 * @example
 * await followExternalSetpoint.call(handler, 'netatmo-setpoint', 19);
 */
async function followExternalSetpoint(changedSelector, newValue) {
  try {
    // The selector is in the cache, so a device carries it: `getTargetSelectors`
    // built that cache from the params of these very devices.
    const devices = await this.gladys.device.get({ service: 'thermostat' });
    const drives = (candidateConfig) =>
      candidateConfig.pilot_wire_features.includes(changedSelector) ||
      externalUnits(candidateConfig).some((unit) => unit.target_feature === changedSelector);
    const driving = devices.filter((candidate) => {
      const candidateConfig = buildParamsConfig(candidate);
      return candidateConfig && drives(candidateConfig);
    });
    // Two thermostats may drive one unit (G): the change is for the one running.
    // Held on a stopped one, the running one wrote its own setpoint back over it.
    const device = driving.find((candidate) => !isStopped(candidate)) || driving[0];
    if (!device) {
      return;
    }
    // Found through its params, so it has some, and the config is never null.
    const config = buildParamsConfig(device);
    // Found through one of the two params, so the changed feature is either the
    // real thermostat's setpoint or a pilot-wire heater's order. A pilot-wire
    // heater is never external — a real thermostat given a wire is read as
    // `pilot-wire` — and its order is what a second writer, the module's
    // button, can change.
    const pilotWire = config.pilot_wire_features.includes(changedSelector);
    // An order that is no PILOT_WIRE_MODE value means nothing to the thermostat,
    // and must not become the reference the next report is compared against.
    if (pilotWire && newValue !== PILOT_WIRE_MODE.OFF && presetForPilotWireOrder(newValue, config) === undefined) {
      return;
    }
    // Our own write, reported back. The mark is *kept* rather than consumed: a
    // change is what differs from the last value this service wrote, not what
    // arrives after it. Zigbee2MQTT reports periodically and Netatmo is polled
    // every two minutes, both re-emitting an unchanged value — consuming the
    // mark on the first report would make the second one look like a setting
    // made on the device, arm a hold, rewrite the same value (a cloud call per
    // poll), and start the cycle again on the next report. The visible result is
    // a thermostat stuck in "manual" for ever.
    // A hold belongs to a *change*, and a change is a value that differs from the
    // previous report. This is what a restart exposes: the marks of what this
    // service wrote live in memory and are gone, the integration reconnects and
    // re-reports the setpoint the schedule had already applied, and that
    // unchanged value used to be read as a turn of the dial — every update,
    // reboot or power cut left the thermostat in "manual" until the next slot.
    // Worse, when the write at startup failed because the integration was not
    // connected yet, the stale value the device still held was the one kept.
    //
    // The reference is seeded at service start from what the database already
    // knows (`primeObservedSetpoints`), so it exists before the first report. It
    // deliberately is NOT read from the database here: `device.saveState`
    // persists this very report on the same event, and by this point — two awaits
    // in, one of them a SQL query — the row may already carry the new value,
    // which would compare equal to itself and never arm a hold.
    //
    // Read before the self-write check below, not after: a report that check
    // swallows is still a report, and leaving the reference unset there would
    // make the next genuine change look like a first one and go unheld.
    const changed = observeReport(this.observedSetpoints, changedSelector, newValue);
    if (this.selfWrittenSetpoints.get(changedSelector) === newValue) {
      return;
    }
    // No reference at all: a setpoint Gladys has never known, on a thermostat
    // added since the service started. There is nothing to call a change
    // against, so this report only establishes the reference.
    if (!changed) {
      return;
    }
    await followOrRemember(this.observedSetpoints, changedSelector, newValue, () =>
      inThermostatTurn.call(this, device, drives, async (fresh, freshConfig) => {
        if (pilotWire) {
          await onPilotWireOrderChanged.call(this, fresh, freshConfig, newValue, changedSelector);
          return;
        }
        // Already held at this value, which is the same reasoning one step further:
        // the first report of a setting made on the device arms the hold, and every
        // periodic report after it carries that same value. Re-arming on those would
        // push the expiry forward on every report — every 15 s on Zigbee2MQTT, every
        // two minutes on a polled Netatmo — so a hold meant to last 30 minutes would
        // never end and a thermostat with a programme would never get it back. The
        // hold is stored in the feature's own unit (C.3), which is the unit this
        // value arrives in, so the two compare directly.
        const setpoint = await inMainDeviceUnit(this.gladys, freshConfig, changedSelector, newValue);
        if (setpoint === null) {
          throw new Error(`the main device of ${device.selector} cannot be read`);
        }
        const hold = getManualHold(fresh);
        if (hold && hold.setpoint === setpoint) {
          return;
        }
        logger.info(`Thermostat: setpoint ${newValue} changed on the device itself for ${changedSelector}, holding it`);
        // The hold is armed directly rather than through `setValue`: the device
        // already carries this value — it is what it just reported — so writing it
        // back would be a cloud call or a Zigbee message per report, and
        // `writeSetpoint` hands the running mode back first, kicking a thermostat
        // that was in AUTO, OFF or its own vendor programme into heating or cooling.
        // The value is stored in the feature's own unit, which is what a hold on an
        // external thermostat is stored in (C.3).
        await setManualHold.call(this, fresh, setpoint, await holdExpiry.call(this, fresh));
        // The other devices of the thermostat follow at once (A.0.5).
        if (freshConfig.other_devices.length > 0) {
          this.triggerApplySchedules();
        }
      }),
    );
  } catch (e) {
    logger.warn(`Thermostat: could not hold an external setpoint change: ${e.message}`);
  }
}

/**
 * @description Start a thermostat switched on from the unit on the setpoint the
 * unit carries, when it is not the one this service last wrote.
 *
 * A remote sends its whole state with each press: switching the unit off with
 * 21 °C on the remote reports the power cut and the new setpoint in the same
 * poll. The setpoint arms a hold, and the stop the power triggers drops it, in
 * whichever order the two land — so the thermostat started again on its preset
 * and wrote 20.5 °C back over the 21 °C the unit had been given. The unit
 * still carries that setpoint, since an air conditioner is stopped through its
 * power and no setpoint follows (C.0.1): it is held here, like a turn of the
 * dial on the device. A unit still on the setpoint Gladys wrote changes nothing,
 * and with no mark — the service restarted since — there is nothing to call a
 * change against.
 * @param {object} device - The thermostat device being started.
 * @param {string} selector - The setpoint feature of the unit switched on.
 * @returns {Promise<void>}
 * @example
 * await holdUnitSetpoint.call(handler, device, 'ac-setpoint');
 */
async function holdUnitSetpoint(device, selector) {
  // Found by its params, which always build a config.
  const config = buildParamsConfig(device);
  const written = this.selfWrittenSetpoints ? this.selfWrittenSetpoints.get(selector) : undefined;
  if (written === undefined) {
    return;
  }
  const target = await getFeatureBySelector(this.gladys, selector);
  const value = target ? target.feature.last_value : null;
  if (value === null || Number(value) === Number(written)) {
    return;
  }
  // Stored in the main device's unit, which is what a hold is read in (C.3).
  const setpoint = await inMainDeviceUnit(this.gladys, config, selector, Number(value));
  const hold = getManualHold(device);
  if (setpoint === null || (hold && hold.setpoint === setpoint)) {
    return;
  }
  logger.info(`Thermostat: ${device.selector} started on the setpoint ${value} the unit carries, holding it`);
  await setManualHold.call(this, device, setpoint, await holdExpiry.call(this, device));
}

/**
 * @description Keep a unit switched on from its remote during an Off point of
 * the programme on, until the next point.
 *
 * The thermostat is not stopped then — it follows its programme, whose point is
 * Off — so the start of a stopped thermostat does not apply, and the next pass
 * powered the unit off again within the minute (forum 11074). Switching it on by
 * hand is a decision, like turning its dial: it is held, on the setpoint the
 * unit carries, until the programme's next point, exactly as a setpoint changed
 * on the device is. An open window still wins, and a hold still in force or a
 * preset picked by hand is left as it is, which the programme does not drive
 * (programmeKeepsOff: a hold past its end no longer counts).
 * @param {object} device - The thermostat the unit belongs to.
 * @param {string} selector - The setpoint feature of the unit.
 * @returns {Promise<void>}
 * @example
 * await holdRemoteStartOnOffPoint.call(handler, device, 'ac-setpoint');
 */
async function holdRemoteStartOnOffPoint(device, selector) {
  if (!(await programmeKeepsOff(device))) {
    return;
  }
  // Found by its params, which always build a config.
  const config = buildParamsConfig(device);
  // The window wins only once it has suspended the heating (THERMOSTAT_WINDOW_DELAY).
  if (
    config.window_features.length > 0 &&
    (await findOpenWindow(this.gladys, config.window_features, config.window_delay, this.windowOpenedAt))
  ) {
    return;
  }
  const target = await getFeatureBySelector(this.gladys, selector);
  const value = target ? target.feature.last_value : null;
  // Stored in the main device's unit, which is what a hold is read in (C.3).
  const setpoint = value === null ? null : await inMainDeviceUnit(this.gladys, config, selector, Number(value));
  if (setpoint === null) {
    logger.info(`Thermostat: ${device.selector} switched on during an Off point, but its unit reports no setpoint`);
    return;
  }
  logger.info(
    `Thermostat: ${device.selector} switched on from the device during an Off point, holding ${value} until the next point`,
  );
  await setManualHold.call(this, device, setpoint, await holdExpiry.call(this, device));
  this.triggerApplySchedules();
}

/**
 * @description Follow a unit switched off from its remote, or its vendor app.
 *
 * - **During an Off point** of the programme the thermostat follows, the unit
 *   was only on because someone switched it on (holdRemoteStartOnOffPoint) or
 *   picked a preset: that decision is undone, the hold and the preset go, and
 *   the Off point keeps the unit off until the next point. Stopping the
 *   thermostat there left it stopped past that point: Comfort at 06:00 never
 *   started, then or on any day after.
 * - **On any other point**, the thermostat is stopped until the programme's
 *   next point, which starts it again (regulateDevice). A report of a power cut
 *   is also what a write that timed out after the unit obeyed, or a unit coming
 *   back off after a power cut, looks like: kept like the widget's Off, that
 *   stop left the house without heating until someone noticed.
 * - **Without a programme**, or on one with no point, there is no next point to
 *   start it again: it is stopped like the widget's Off, until the remote or
 *   Gladys starts it.
 * @param {object} device - The thermostat the unit belongs to.
 * @param {object} modeFeature - Its mode feature.
 * @returns {Promise<void>}
 * @example
 * await stopFromUnit.call(handler, device, modeFeature);
 */
async function stopFromUnit(device, modeFeature) {
  const schedule = await getScheduleOfDevice(device.id);
  // Resolved from the transitions read with the schedule, as programmeKeepsOff does.
  const point = schedule ? await pointInForce(schedule.transitions) : null;
  if (point && point.preset === 'off') {
    const presetFeature = getFeature(device, DEVICE_FEATURE_TYPES.THERMOSTAT.PRESET);
    const preset = getPreset(device);
    if (presetFeature && preset !== null && preset !== 'schedule') {
      logger.info(`Thermostat: ${device.selector} switched off from the device during an Off point, back to it`);
      // Back to the programme, which drops the hold with the preset.
      await this.setValue(device, presetFeature, THERMOSTAT_PRESET.SCHEDULE);
    } else if (getManualHold(device)) {
      logger.info(`Thermostat: ${device.selector} switched off from the device during an Off point, hold dropped`);
      await clearManualHold.call(this, device);
      this.triggerApplySchedules();
    }
    return;
  }
  const until = schedule ? await nextPointTimestamp.call(this, schedule.transitions) : null;
  logger.info(
    `Thermostat: ${device.selector} powered off from the device itself, stopped ` +
      `${until ? `until ${new Date(until).toISOString()}` : 'until started again'}`,
  );
  await this.setValue(device, modeFeature, THERMOSTAT_MODE.OFF);
  // After the stop, which lifts any mark a previous stop left. The mark says the
  // unit made this stop, so that the remote is the one to lift it (N1), and when
  // the programme's next point does. A stop whose end could not be recorded
  // would be kept for good: tried once more, then the thermostat is started
  // again rather than left off with nothing to start it. Without an end, a lost
  // mark only costs the remote's restart of a unit shared by several thermostats.
  const mark = until !== null ? String(until) : REMOTE_STOP_NO_END;
  try {
    await this.gladys.device.setParam(device, REMOTE_STOP_UNTIL_PARAM, mark);
  } catch (e) {
    try {
      await this.gladys.device.setParam(device, REMOTE_STOP_UNTIL_PARAM, mark);
    } catch (retryError) {
      if (until === null) {
        logger.warn(`Thermostat: could not record that ${device.selector} was stopped from its unit`);
        return;
      }
      logger.warn(`Thermostat: could not record when ${device.selector} starts again, starting it now`);
      await this.setValue(device, modeFeature, getRunningMode(buildParamsConfig(device)));
    }
  }
}

/**
 * @description Set the units of a thermostat driving several (A.0.5) aside when
 * they are switched off from their remote: they stay off until the programme's
 * next point, and the others go on. During an Off point, switching a unit off
 * undoes what kept the whole thermostat on, which stopFromUnit does.
 * @param {object} device - The thermostat the units belong to.
 * @param {Array<object>} units - The units switched off, as externalUnits returns them.
 * @returns {Promise<boolean>} False when the thermostat itself is to be stopped.
 * @example
 * await setUnitsAside.call(handler, device, units);
 */
async function setUnitsAside(device, units) {
  if (buildParamsConfig(device).other_devices.length === 0) {
    return false;
  }
  const schedule = await getScheduleOfDevice(device.id);
  const point = schedule ? await pointInForce(schedule.transitions) : null;
  if (point && point.preset === 'off') {
    return false;
  }
  const until = schedule ? await nextPointTimestamp.call(this, schedule.transitions) : null;
  const targets = units.map((unit) => unit.target_feature);
  if (!(await setDevicesAside.call(this, device, targets, until))) {
    return false;
  }
  logger.info(`Thermostat: ${targets.join(', ')} powered off from the device, the others of ${device.selector} go on`);
  // Off is what this service stands behind from now on: switched on again, the
  // unit must differ from it, not from the last power written.
  units.forEach((unit) => this.selfWrittenPowers.set(unit.power_feature, 0));
  return true;
}

/**
 * @description Follow a power switched on the real device itself — an air
 * conditioner's remote, its vendor app.
 *
 * Without this the minute loop powers a unit switched off from its remote back
 * on within a minute, for as long as a preset or a hold is in force. A power cut
 * on the device stops the thermostat until the programme's next point
 * (stopFromUnit), and powering a stopped unit on from its remote starts the
 * thermostat again.
 * A change is told apart from the reports of the powers this service wrote by
 * the same two marks as a setpoint (C.0.1).
 * @param {string} changedSelector - Selector of the feature that changed.
 * @param {number} newValue - The value it changed to.
 * @returns {Promise<void>}
 * @example
 * await followExternalPower.call(handler, 'melcloud-power', 0);
 */
async function followExternalPower(changedSelector, newValue) {
  const value = Number(newValue);
  try {
    // Recorded before the self-write check, for the reason given on the setpoint.
    const changed = observeReport(this.observedPowers, changedSelector, value);
    if (!changed || this.selfWrittenPowers.get(changedSelector) === value) {
      return;
    }
    await followOrRemember(this.observedPowers, changedSelector, value, async () => {
      const devices = await this.gladys.device.get({ service: 'thermostat' });
      // The units of a thermostat this power switches: one, unless several of its
      // devices share a contactor.
      const unitsOf = (config) => externalUnits(config).filter((unit) => unit.power_feature === changedSelector);
      const drives = (config) => unitsOf(config).length > 0;
      const driven = devices.filter((device) => drives(buildParamsConfig(device) || {}));
      // A unit switched on starts the thermostats it stopped itself, never one
      // stopped from Gladys: a heating thermostat stopped for the season would
      // otherwise start on every remote press, and fight the cooling one for the
      // unit's mode on every pass. A unit only one thermostat drives is the
      // exception: the press can only be for it, and left stopped it would switch
      // the unit straight back off.
      const startsAny = driven.length === 1;
      await Promise.all(
        driven.map((candidate) =>
          inThermostatTurn.call(this, candidate, drives, async (device, config) => {
            const modeFeature = getFeature(device, DEVICE_FEATURE_TYPES.THERMOSTAT.MODE);
            if (!modeFeature) {
              return;
            }
            // Written through `setValue`, like a press on the widget: the stop and
            // the start then follow the one path the widget and the scenes take
            // (D.0) — the hold dropped on a stop, the programme's own stop lifted.
            const units = unitsOf(config);
            const [{ target_feature: setpointSelector }] = units;
            if (value === 0 && !isStopped(device)) {
              if (!(await setUnitsAside.call(this, device, units))) {
                await stopFromUnit.call(this, device, modeFeature);
              }
            } else if (value !== 0 && isStopped(device)) {
              if (!startsAny && !isRemoteStop(device)) {
                logger.info(
                  `Thermostat: ${changedSelector} powered on from the device, ${device.selector} stays stopped`,
                );
                return;
              }
              logger.info(
                `Thermostat: ${changedSelector} powered on from the device itself, starting ${device.selector}`,
              );
              // Before the start: it triggers the regulation pass, which must find
              // the hold rather than write the preset's setpoint over the unit's.
              // The hold is best effort, like the missing-mark cases above: a lookup
              // that fails must not cost the start, or the next pass would find the
              // thermostat still stopped and cut the power the user just turned on.
              try {
                await holdUnitSetpoint.call(this, device, setpointSelector);
              } catch (e) {
                logger.warn(`Thermostat: could not hold the setpoint ${device.selector} carries: ${e.message}`);
              }
              await this.setValue(device, modeFeature, getRunningMode(buildParamsConfig(device)));
            } else if (value !== 0) {
              const targets = units.map((unit) => unit.target_feature);
              if (await takeDevicesBack.call(this, device, targets)) {
                logger.info(`Thermostat: ${targets.join(', ')} powered on again, ${device.selector} drives it again`);
                this.triggerApplySchedules();
                return;
              }
              await holdRemoteStartOnOffPoint.call(this, device, setpointSelector);
            }
          }),
        ),
      );
    });
  } catch (e) {
    logger.warn(`Thermostat: could not follow a power change made on the device: ${e.message}`);
  }
}

/**
 * @description Follow a report once the previous ones of the same feature are
 * dealt with. Cheap rejection first: NEW_STATE fires for every feature in the
 * house, and almost none of them is driven by a thermostat. While the selectors
 * are not known — a thermostat was just saved — the report takes its turn before
 * they are looked up: two lookups may end in the other order.
 * @param {string} kind - What is reported, 'setpoint' or 'power'.
 * @param {Set<string>|null} known - The selectors of that kind the thermostats drive, when cached.
 * @param {Function} getSelectors - The lookup of those selectors.
 * @param {Function} follow - What to do with the report.
 * @param {string} changedSelector - Selector of the feature that changed.
 * @param {number} newValue - The value it changed to.
 * @returns {Promise<void>}
 * @example
 * await followInTurn.call(this, 'power', null, getPowerSelectors, followExternalPower, 'ac-power', 0);
 */
async function followInTurn(kind, known, getSelectors, follow, changedSelector, newValue) {
  if (newValue === null || newValue === undefined || (known && !known.has(changedSelector))) {
    return;
  }
  await inTurn.call(this, `${kind} ${changedSelector}`, async () => {
    try {
      const selectors = await getSelectors.call(this);
      if (selectors.has(changedSelector)) {
        await follow.call(this, changedSelector, newValue);
      }
    } catch (e) {
      logger.warn(`Thermostat: could not follow a ${kind} change made on the device: ${e.message}`);
    }
  });
}

/**
 * @description Follow the reports of a setpoint, or a pilot-wire order, one after
 * the other. Off then eco pressed on a module are two decisions: the first one
 * reads the programme before it is recorded, and the second one, overtaking it,
 * found nothing to undo — the module was switched off again by the next pass.
 * @param {string} changedSelector - Selector of the feature that changed.
 * @param {number} newValue - The value it changed to.
 * @returns {Promise<void>}
 * @example
 * await onExternalSetpointChanged.call(handler, 'netatmo-setpoint', 19);
 */
async function onExternalSetpointChanged(changedSelector, newValue) {
  await followInTurn.call(
    this,
    'setpoint',
    this.targetSelectorsCache,
    getTargetSelectors,
    followExternalSetpoint,
    changedSelector,
    newValue,
  );
}

/**
 * @description Follow the reports of a power one after the other, for the same
 * reason as the setpoints.
 * @param {string} changedSelector - Selector of the feature that changed.
 * @param {number} newValue - The value it changed to.
 * @returns {Promise<void>}
 * @example
 * await onExternalPowerChanged.call(handler, 'melcloud-power', 0);
 */
async function onExternalPowerChanged(changedSelector, newValue) {
  await followInTurn.call(
    this,
    'power',
    this.powerSelectorsCache,
    getPowerSelectors,
    followExternalPower,
    changedSelector,
    newValue,
  );
}

/**
 * @description The key of the pending check of one window for one thermostat
 * (scheduleWindowCheck). Selectors are slugs, so a space cannot occur in either.
 * @param {string} thermostatSelector - The thermostat waiting on the opening.
 * @param {string} windowSelector - The sensor that opened.
 * @returns {string} The key in `windowTimers`.
 * @example
 * windowTimerKey('thermostat-living-room', 'window-sensor'); // 'thermostat-living-room window-sensor'
 */
function windowTimerKey(thermostatSelector, windowSelector) {
  return `${thermostatSelector} ${windowSelector}`;
}

/**
 * @description Check a thermostat again once the delay of an opening has run
 * out, rather than at the next minute tick. The regulation pass decides: it
 * suspends the heating if the window is still open, and leaves it alone if it
 * was closed in the meantime. A thermostat watching several windows (A.1.1)
 * waits on each of them apart: keyed by the thermostat alone, a second opening
 * replaced the first one's check, and its closing dropped a check the first
 * window still needed.
 * @param {string} thermostatSelector - The thermostat waiting on the opening.
 * @param {string} windowSelector - The sensor that opened.
 * @param {number} delayMs - Time left before the delay runs out.
 * @returns {undefined}
 * @example
 * scheduleWindowCheck.call(handler, 'thermostat-living-room', 'window-sensor', 60000);
 */
function scheduleWindowCheck(thermostatSelector, windowSelector, delayMs) {
  const key = windowTimerKey(thermostatSelector, windowSelector);
  const pending = this.windowTimers.get(key);
  if (pending) {
    clearTimeout(pending.timer);
  }
  const timer = setTimeout(() => {
    this.windowTimers.delete(key);
    this.triggerApplySchedules();
  }, delayMs);
  this.windowTimers.set(key, { timer, window: windowSelector });
}

/**
 * @description Called when a device feature state changes.
 * If the feature is a configured window sensor and the window is now open,
 * turn off the associated heating switch — at once, or once it has stayed open
 * THERMOSTAT_WINDOW_DELAY seconds. Once it closes again, a regulation pass is
 * run straight away rather than at the next minute tick.
 * Services emit EVENTS.DEVICE.NEW_STATE with { device_feature_external_id, state };
 * the legacy { device_feature, last_value } shape is also accepted.
 * @param {object} event - The device new-state event payload.
 * @returns {Promise<void>}
 * @example
 * await thermostatHandler.onDeviceNewState({ device_feature_external_id: 'zigbee2mqtt:xx', state: 0 });
 */
async function onDeviceNewState(event) {
  if (!event) {
    return;
  }
  const newValue = event.state !== undefined ? event.state : event.last_value;
  let changedSelector = event.device_feature || event.device_feature_selector || null;
  if (!changedSelector && event.device_feature_external_id) {
    const feature = this.gladys.stateManager.get('deviceFeatureByExternalId', event.device_feature_external_id);
    changedSelector = feature ? feature.selector : null;
  }
  if (!changedSelector) {
    return;
  }
  // The run of the service this change arrived in: a stop, or a stop and a start,
  // during one of the awaits below makes it stale (see `lifecycle`).
  const { lifecycle } = this;

  // A setpoint changed on a real thermostat — its own dial, the vendor app, its
  // internal programme — is a decision by whoever made it, and Gladys must not
  // undo it: without this the regulation loop rewrites the stored preset within
  // a minute, silently reverting the change and fighting the device for ever.
  // It is held exactly like a turn of the widget dial (section D).
  // The same goes for the power of an air conditioner switched from its remote.
  // Both take their turn at once: a report waiting between the two could be
  // overtaken by the next one.
  await Promise.all([
    onExternalSetpointChanged.call(this, changedSelector, newValue),
    onExternalPowerChanged.call(this, changedSelector, newValue),
  ]);

  if (newValue === null || newValue === undefined) {
    return;
  }
  try {
    // Cheap rejection first: most events in a house are not a configured window.
    const windowSelectors = await getWindowSelectors.call(this);
    // The service may have stopped during the awaits: its timers and openings are
    // already cleared, and nothing recorded now would ever be cleared again.
    if (this.lifecycle !== lifecycle || !windowSelectors.has(changedSelector)) {
      return;
    }
    if (newValue !== 0) {
      // Closed: the next opening starts a new count, and the checks waiting on
      // this one have nothing left to cut.
      this.windowOpenedAt.delete(changedSelector);
      let dropped = 0;
      this.windowTimers.forEach(({ timer, window }, key) => {
        if (window === changedSelector) {
          clearTimeout(timer);
          this.windowTimers.delete(key);
          dropped += 1;
        }
      });
      // The heating comes back now, as it was cut — waiting for the next
      // tick left it off for up to a minute, and a pilot-wire card said its
      // order was on its way all that time. Only on a closing this listener saw
      // open: a contact re-reports its state, and every report of a window
      // closed for hours would otherwise run a pass. Nor when a check was still
      // waiting on it: closed before its delay ran out, it cut nothing.
      if (this.openWindows.delete(changedSelector) && dropped === 0) {
        logger.info(`Thermostat: window closed (${changedSelector}), regulating again`);
        this.triggerApplySchedules();
      }
      return;
    }
    this.openWindows.add(changedSelector);
    // A contact re-reporting an opening already seen keeps its first time: the
    // delay runs from when the window opened, not from its latest report.
    if (!this.windowOpenedAt.has(changedSelector)) {
      this.windowOpenedAt.set(changedSelector, Date.now());
    }
    const openedAt = this.windowOpenedAt.get(changedSelector);

    const thermostatDevices = await this.gladys.device.get({ service: 'thermostat' });
    // The window may also have closed, or closed and opened again, during the
    // lookup: this opening is then over, and must not arm a check on its old time.
    if (
      this.lifecycle !== lifecycle ||
      this.windowOpenedAt.get(changedSelector) !== openedAt ||
      !thermostatDevices ||
      thermostatDevices.length === 0
    ) {
      return;
    }
    await Promise.all(
      thermostatDevices.map(async (device) => {
        // Window and switch are device-owned params: no dashboard read here.
        // buildParamsConfig already returns null fields for the params it misses,
        // so the checks below cover both an unconfigured and an absent config.
        const paramsConfig = buildParamsConfig(device) || {};
        // Several opening sensors may stop one thermostat (A.1.1): any of them
        // opening is enough.
        const { window_features: windowFeatures = [], switch_features: switchFeatures = [] } = paramsConfig;
        if (!windowFeatures.includes(changedSelector)) {
          return;
        }
        // A door opened to come in and closed right behind must not cut the
        // heating: the cut waits for the delay, and is left to the regulation
        // pass that runs when it ends.
        const remaining = openedAt + paramsConfig.window_delay * 1000 - Date.now();
        if (remaining > 0) {
          logger.info(
            `Thermostat: window opened (${changedSelector}) for ${device.selector},` +
              ` suspending the heating in ${Math.ceil(remaining / 1000)} s if it stays open`,
          );
          scheduleWindowCheck.call(this, device.selector, changedSelector, remaining);
          return;
        }
        // An external thermostat carries no setpoint feature and no switch: it is
        // stopped by writing its mode and the frost setpoint, exactly as the
        // minute loop does. Requiring either here is what used to skip it
        // entirely, leaving the heating on until the next tick.
        if (isExternal(paramsConfig)) {
          logger.info(`Thermostat: window opened (${changedSelector}) for ${device.selector}, stopping it`);
          try {
            await Promise.all(
              externalUnits(paramsConfig).map((unit) =>
                stopExternalThermostat(
                  this.gladys,
                  unit,
                  `window open, ${device.selector}`,
                  this.selfWrittenSetpoints,
                  this.selfWrittenPowers,
                ),
              ),
            );
          } catch (e) {
            logger.warn(`Thermostat: Failed to stop an external thermostat on window open: ${e.message}`);
          }
          return;
        }
        // A pilot-wire heater is put on frost protection, like the minute loop
        // does: it holds no switch, and waiting for the next tick left it on
        // comfort for up to a minute with the window open. A stopped one keeps
        // its off: frost protection would only raise it.
        if (paramsConfig.pilot_wire_feature) {
          const stopped = isStopped(device);
          logger.info(
            `Thermostat: window opened (${changedSelector}) for ${device.selector}, sending ${
              stopped ? 'off' : 'frost protection'
            }`,
          );
          await drivePilotWire(
            this.gladys,
            device,
            paramsConfig,
            'off',
            `window open, ${device.selector}`,
            this.selfWrittenSetpoints,
            stopped ? {} : { order: PILOT_WIRE_MODE.FROST_PROTECTION },
          );
          return;
        }
        const thermostatFeature = getThermostatFeature(device);
        if (!thermostatFeature || switchFeatures.length === 0) {
          return;
        }
        logger.info(
          `Thermostat: window opened (${changedSelector})` +
            ` for ${thermostatFeature.selector}, turning switch OFF immediately`,
        );
        await Promise.all(
          switchFeatures.map(async (switchFeature) => {
            try {
              const sw = await getFeatureBySelector(this.gladys, switchFeature);
              if (sw && sw.feature.last_value !== 0) {
                await this.gladys.device.setValue(sw.device, sw.feature, 0);
              }
            } catch (e) {
              logger.warn(`Thermostat: Failed to turn off switch on window open: ${e.message}`);
            }
          }),
        );
      }),
    );
  } catch (e) {
    logger.warn(`Thermostat onDeviceNewState error: ${e.message}`);
  }
}

module.exports = {
  onDeviceNewState,
  onExternalSetpointChanged,
  onExternalPowerChanged,
  primeObservedSetpoints,
  getTargetSelectors,
  getPowerSelectors,
  getWindowSelectors,
  invalidateDeviceCaches,
  postUpdate,
};

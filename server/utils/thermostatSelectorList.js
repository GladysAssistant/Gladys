// A thermostat param naming its window or temperature sensors holds either one
// selector — the format every device saved before several were allowed carries —
// or a JSON array of them (docs/specs/thermostat.md A.1.1). Shared by the server
// regulation loop, the device migration, the edit page and the dashboard widget,
// so every reader agrees on what the param says.

/**
 * @description Read a sensor param as a list of selectors.
 * A malformed array is read as a single selector rather than throwing: the loop
 * then finds no sensor by that name, instead of failing the whole pass.
 * @param {*} value - Raw param value: a selector, a JSON array of selectors, or empty.
 * @returns {Array<string>} The selectors, without empty or duplicate entries.
 * @example
 * parseSelectorList('["salon-window","kitchen-door"]'); // ['salon-window', 'kitchen-door']
 * parseSelectorList('salon-window'); // ['salon-window']
 */
function parseSelectorList(value) {
  if (value === null || value === undefined) {
    return [];
  }
  let list = [value];
  if (Array.isArray(value)) {
    list = value;
  } else if (typeof value === 'string' && value.trim().startsWith('[')) {
    try {
      // Text starting with `[` that parses is an array: JSON allows nothing else.
      list = JSON.parse(value);
    } catch (e) {
      list = [value];
    }
  }
  const selectors = [];
  list.forEach((selector) => {
    if (typeof selector !== 'string') {
      return;
    }
    const trimmed = selector.trim();
    if (trimmed !== '' && !selectors.includes(trimmed)) {
      selectors.push(trimmed);
    }
  });
  return selectors;
}

/**
 * @description Write a list of selectors back as a param value.
 * A single sensor stays a plain selector, so a device with one sensor carries
 * exactly what it did before several were allowed.
 * @param {Array<string>} selectors - The selectors to store.
 * @returns {string} The param value: '' for none, the selector for one, a JSON array otherwise.
 * @example
 * serializeSelectorList(['salon-window']); // 'salon-window'
 */
function serializeSelectorList(selectors) {
  const list = parseSelectorList(selectors);
  if (list.length === 0) {
    return '';
  }
  if (list.length === 1) {
    return list[0];
  }
  return JSON.stringify(list);
}

/**
 * @description Read the other real devices of an external thermostat
 * (THERMOSTAT_OTHER_DEVICES, docs/specs/thermostat.md A.0.5).
 * Like the lists above, a value that cannot be read never throws: it stands for
 * no other device.
 * @param {*} value - Raw param value: a JSON array of objects, or empty.
 * @param {string} [mainTarget] - The setpoint of the main device, never listed again.
 * @returns {Array<{target: string, mode: string|null, power: string|null, state: string|null}>} The
 * devices, without one that has no setpoint or a setpoint already listed.
 * @example
 * parseOtherDevices('[{"target":"radiator-2-setpoint"}]');
 */
function parseOtherDevices(value, mainTarget = undefined) {
  let list = value;
  if (typeof value === 'string') {
    try {
      list = JSON.parse(value);
    } catch (e) {
      list = [];
    }
  }
  if (!Array.isArray(list)) {
    return [];
  }
  const read = (selector) => (typeof selector === 'string' && selector.trim() !== '' ? selector.trim() : null);
  const targets = [mainTarget];
  const devices = [];
  list.forEach((entry) => {
    const target = read(entry && entry.target);
    if (target === null || targets.includes(target)) {
      return;
    }
    targets.push(target);
    devices.push({ target, mode: read(entry.mode), power: read(entry.power), state: read(entry.state) });
  });
  return devices;
}

/**
 * @description Merge the real devices of a thermostat a migration brought on the
 * same setpoint. The device that was already there keeps its own mode, power and
 * state; the migrated one only gives those it had none for.
 * @param {Array<object>} devices - The devices, the main one first, each with
 * `migrated`, true when its setpoint was just re-pointed.
 * @returns {Array<object>} One device per setpoint, in the same order.
 * @example
 * mergeSameTarget([{ target: 'new', migrated: true }, { target: 'new', power: 'new-power', migrated: false }]);
 */
function mergeSameTarget(devices) {
  const merged = new Map();
  devices.forEach((device) => {
    const known = merged.get(device.target);
    if (!known) {
      merged.set(device.target, device);
      return;
    }
    const [own, other] = known.migrated ? [device, known] : [known, device];
    merged.set(device.target, {
      ...own,
      mode: own.mode || other.mode,
      power: own.power || other.power,
      state: own.state || other.state,
    });
  });
  return [...merged.values()];
}

/**
 * @description Write the other real devices of a thermostat back as a param value.
 * @param {Array<object>} devices - The devices to store.
 * @returns {string} The param value: '' for none, a JSON array otherwise, without the empty keys.
 * @example
 * serializeOtherDevices([{ target: 'radiator-2-setpoint', power: null }]);
 */
function serializeOtherDevices(devices) {
  const list = parseOtherDevices(devices).map((device) =>
    Object.fromEntries(Object.entries(device).filter(([, selector]) => selector !== null)),
  );
  return list.length > 0 ? JSON.stringify(list) : '';
}

/**
 * @description Read the devices of a thermostat switched off by hand
 * (THERMOSTAT_DEVICES_OFF, docs/specs/thermostat.md A.0.5).
 * @param {string|null|undefined} value - Raw param value: a JSON object, or empty.
 * @returns {Map<string, number|null>} When each is driven again, by selector, or
 * null with no end. A value that cannot be read stands for none.
 * @example
 * parseDevicesOff('{"heater-2-order":1700000000000}');
 */
function parseDevicesOff(value) {
  let stored = null;
  try {
    stored = JSON.parse(value || '{}');
  } catch (e) {
    return new Map();
  }
  return new Map(
    Object.entries(stored || {}).map(([selector, until]) => [selector, Number.isFinite(until) ? until : null]),
  );
}

module.exports = {
  parseDevicesOff,
  parseSelectorList,
  serializeSelectorList,
  parseOtherDevices,
  mergeSameTarget,
  serializeOtherDevices,
};

const { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } = require('../../../utils/constants');

const names = {
  alarm: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.SIREN,
      type: DEVICE_FEATURE_TYPES.SIREN.BINARY,
    },
  },
  contact: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.OPENING_SENSOR,
      type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
    },
    reversedValue: true,
  },
  garage_door_contact: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.OPENING_SENSOR,
      type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
    },
  },
  eco_mode: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.SWITCH,
      type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
    },
  },
  occupancy: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.MOTION_SENSOR,
      type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
    },
  },
  interlock: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.SWITCH,
      type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
    },
  },
  carbon_monoxide: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.CO_SENSOR,
      type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
    },
  },
  presence: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.MOTION_SENSOR,
      type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
    },
  },
  rain: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.RAIN_SENSOR,
      type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
    },
  },
  smoke: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.SMOKE_SENSOR,
      type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
    },
  },
  test: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.SIREN,
      type: DEVICE_FEATURE_TYPES.SIREN.TEST_IN_PROGRESS,
    },
  },
  child_lock: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.CHILD_LOCK,
      type: DEVICE_FEATURE_TYPES.CHILD_LOCK.BINARY,
    },
  },
  state: {
    types: {
      light: {
        category: DEVICE_FEATURE_CATEGORIES.LIGHT,
        type: DEVICE_FEATURE_TYPES.LIGHT.BINARY,
      },
      lock: {
        category: DEVICE_FEATURE_CATEGORIES.CHILD_LOCK,
        type: DEVICE_FEATURE_TYPES.CHILD_LOCK.BINARY,
      },
      switch: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.BINARY,
      },
    },
  },
  trigger: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.SWITCH,
      type: DEVICE_FEATURE_TYPES.SWITCH.BINARY,
    },
  },
  vibration: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.VIBRATION_SENSOR,
      type: DEVICE_FEATURE_TYPES.VIBRATION_SENSOR.BINARY,
    },
  },
  water_leak: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.LEAK_SENSOR,
      type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
    },
  },
  // Some leak detectors publish the alarm as `water` instead of `water_leak`,
  // e.g. the IAS zone water devices of zigbee-herdsman-converters.
  water: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.LEAK_SENSOR,
      type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
    },
  },
  battery_low: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.BATTERY_LOW,
      type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
    },
  },
  tamper: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.TAMPER,
      type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
    },
  },
  input: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.INPUT,
      type: DEVICE_FEATURE_TYPES.INPUT.BINARY,
    },
  },
  // Outdoor sirens exposing their alarm as a switch, like the NEO NAS-AB06B2
  // https://www.zigbee2mqtt.io/devices/NAS-AB06B2.html
  alarm_switch: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.SIREN,
      type: DEVICE_FEATURE_TYPES.SIREN.BINARY,
    },
  },
  // Whether the device has been tampered with (read-only), next to the switch enabling
  // the tamper detection itself (writable)
  tamper_alarm: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.TAMPER,
      type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
    },
  },
  tamper_alarm_switch: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.SWITCH,
      type: DEVICE_FEATURE_TYPES.SWITCH.BINARY,
    },
  },
  // Battery of the device is currently being recharged (solar panel, USB…)
  charging: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.BATTERY,
      type: DEVICE_FEATURE_TYPES.BATTERY.CHARGING,
    },
  },
  // Silences the siren of a smoke/CO detector for a few minutes, e.g. Heiman HS1SA-E-PLUS.
  // It is the writable counterpart of the read-only `muted` state, which says whether the
  // detector is currently silenced: a user hushing a false alarm from Gladys writes here.
  // https://www.zigbee2mqtt.io/devices/HS1SA-E-PLUS.html
  temporary_mute: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.SMOKE_SENSOR,
      type: DEVICE_FEATURE_TYPES.SMOKE_SENSOR.TEMPORARY_MUTE,
    },
  },
  // SONOFF SWV water valve
  // https://www.zigbee2mqtt.io/devices/SWV.html
  auto_close_when_water_shortage: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.WATER_VALVE,
      type: DEVICE_FEATURE_TYPES.WATER_VALVE.AUTO_CLOSE_WHEN_WATER_SHORTAGE,
    },
  },
  valve_work_state: {
    feature: {
      category: DEVICE_FEATURE_CATEGORIES.WATER_VALVE,
      type: DEVICE_FEATURE_TYPES.WATER_VALVE.VALVE_WORK_STATE,
    },
  },
};

module.exports = {
  type: 'binary',
  writeValue: (expose, value) => {
    const { [expose.name]: mapping = {} } = names;
    const reversed = mapping.reversedValue || false;

    if ((value === 1 && !reversed) || (value === 0 && reversed)) {
      return expose.value_on;
    }

    return expose.value_off;
  },
  readValue: (expose, value) => {
    const { [expose.name]: mapping = {} } = names;
    const reversed = mapping.reversedValue || false;

    switch (value) {
      case expose.value_on:
        return reversed ? 0 : 1;
      case expose.value_off:
        return reversed ? 1 : 0;
      default:
        return undefined;
    }
  },
  feature: {
    category: DEVICE_FEATURE_CATEGORIES.SWITCH,
    type: DEVICE_FEATURE_TYPES.SWITCH.BINARY,
    min: 0,
    max: 1,
  },
  names,
};

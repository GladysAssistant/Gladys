const { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES, DEVICE_FEATURE_UNITS } = require('../../../utils/constants');

/**
 * @description Build the Gladys feature of a ZLinky_TIC apparent power label.
 * @param {string} name - Default name of the feature.
 * @param {string} type - Teleinformation feature type.
 * @returns {object} The feature definition.
 * @example
 * buildZlinkyApparentPowerFeature('Puissance apparente instantanée soutirée', 'sinsts');
 */
function buildZlinkyApparentPowerFeature(name, type) {
  return {
    feature: {
      name,
      category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
      type,
      unit: DEVICE_FEATURE_UNITS.VOLT_AMPERE,
    },
  };
}

const ZLINKY_APPARENT_POWER_FEATURES = {
  SMAXN: buildZlinkyApparentPowerFeature(
    'Puissance apparente maximale soutirée n',
    DEVICE_FEATURE_TYPES.TELEINFORMATION.SMAXN,
  ),
  SMAXN1: buildZlinkyApparentPowerFeature(
    'Puissance apparente maximale soutirée n Phase 1',
    DEVICE_FEATURE_TYPES.TELEINFORMATION.SMAXN1,
  ),
  SMAXN2: buildZlinkyApparentPowerFeature(
    'Puissance apparente maximale soutirée n Phase 2',
    DEVICE_FEATURE_TYPES.TELEINFORMATION.SMAXN2,
  ),
  SMAXN3: buildZlinkyApparentPowerFeature(
    'Puissance apparente maximale soutirée n Phase 3',
    DEVICE_FEATURE_TYPES.TELEINFORMATION.SMAXN3,
  ),
  SINSTS: buildZlinkyApparentPowerFeature(
    'Puissance apparente instantanée soutirée',
    DEVICE_FEATURE_TYPES.TELEINFORMATION.SINSTS,
  ),
  SINSTS1: buildZlinkyApparentPowerFeature(
    'Puissance apparente instantanée soutirée Phase 1',
    DEVICE_FEATURE_TYPES.TELEINFORMATION.SINSTS1,
  ),
  SINSTS2: buildZlinkyApparentPowerFeature(
    'Puissance apparente instantanée soutirée Phase 2',
    DEVICE_FEATURE_TYPES.TELEINFORMATION.SINSTS2,
  ),
  SINSTS3: buildZlinkyApparentPowerFeature(
    'Puissance apparente instantanée soutirée Phase 3',
    DEVICE_FEATURE_TYPES.TELEINFORMATION.SINSTS3,
  ),
  SMAXN_1: buildZlinkyApparentPowerFeature(
    'Puissance apparente maximale soutirée n-1',
    DEVICE_FEATURE_TYPES.TELEINFORMATION.SMAXN_1,
  ),
  SMAXN1_1: buildZlinkyApparentPowerFeature(
    'Puissance apparente maximale soutirée n-1 Phase 1',
    DEVICE_FEATURE_TYPES.TELEINFORMATION.SMAXN1_1,
  ),
  SMAXN2_1: buildZlinkyApparentPowerFeature(
    'Puissance apparente maximale soutirée n-1 Phase 2',
    DEVICE_FEATURE_TYPES.TELEINFORMATION.SMAXN2_1,
  ),
  SMAXN3_1: buildZlinkyApparentPowerFeature(
    'Puissance apparente maximale soutirée n-1 Phase 3',
    DEVICE_FEATURE_TYPES.TELEINFORMATION.SMAXN3_1,
  ),
};

const SWITCH_VOLTAGE_FEATURE = {
  feature: {
    category: DEVICE_FEATURE_CATEGORIES.SWITCH,
    type: DEVICE_FEATURE_TYPES.SWITCH.VOLTAGE,
    unit: DEVICE_FEATURE_UNITS.VOLT,
  },
};

// Energy injected back to the grid: a production index, tracked apart from the consumption so it
// is never counted as consumed.
const PRODUCTION_INDEX_FEATURE = {
  feature: {
    category: DEVICE_FEATURE_CATEGORIES.ENERGY_PRODUCTION_SENSOR,
    type: DEVICE_FEATURE_TYPES.ENERGY_PRODUCTION_SENSOR.INDEX,
    unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
  },
};

// The unit (L or m³) is the one published by the device
const WATER_VOLUME_FEATURE = {
  feature: {
    category: DEVICE_FEATURE_CATEGORIES.VOLUME_SENSOR,
    type: DEVICE_FEATURE_TYPES.VOLUME_SENSOR.DECIMAL,
    unit: DEVICE_FEATURE_UNITS.LITER,
    min: 0,
    max: 1000000000,
  },
};

module.exports = {
  type: 'numeric',
  writeValue: (expose, value) => {
    return value;
  },
  readValue: (expose, value) => {
    if (expose.name === 'linkquality') {
      return Math.round((value * 5) / 255);
    }

    // Gladys has no L/h unit: the feature is in m³/h (see mapUnit)
    if (expose.unit === 'L/h' && typeof value === 'number') {
      return value / 1000;
    }

    return value;
  },
  feature: {
    min: 0,
    max: 10000,
  },
  names: {
    duration: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.DURATION,
        type: DEVICE_FEATURE_TYPES.DURATION.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.SECONDS,
      },
    },
    // Maximum duration of a siren alarm, e.g. Heiman HS2WD-E
    // https://www.zigbee2mqtt.io/devices/HS2WD-E.html
    max_duration: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.DURATION,
        type: DEVICE_FEATURE_TYPES.DURATION.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.SECONDS,
      },
    },
    // How long a siren keeps alarming once triggered, in minutes
    // https://www.zigbee2mqtt.io/devices/NAS-AB06B2.html
    alarm_time: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.DURATION,
        type: DEVICE_FEATURE_TYPES.DURATION.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.MINUTES,
      },
    },
    battery: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.BATTERY,
        type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
        unit: DEVICE_FEATURE_UNITS.PERCENT,
        min: 0,
        max: 100,
      },
    },
    battpercentage: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.BATTERY,
        type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
        unit: DEVICE_FEATURE_UNITS.PERCENT,
        min: 0,
        max: 100,
      },
    },
    brightness: {
      types: {
        light: {
          category: DEVICE_FEATURE_CATEGORIES.LIGHT,
          type: DEVICE_FEATURE_TYPES.LIGHT.BRIGHTNESS,
          min: 0,
          max: 255,
        },
      },
    },
    co2: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.CO2_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.PPM,
      },
    },
    color_temp: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.LIGHT,
        type: DEVICE_FEATURE_TYPES.LIGHT.TEMPERATURE,
        min: 150,
        max: 500,
      },
    },
    current: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.CURRENT,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
        min: 0,
        max: 1000,
      },
    },
    current_a: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.CURRENT,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
        min: 0,
        max: 1000,
      },
    },
    current_b: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.CURRENT,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
        min: 0,
        max: 1000,
      },
    },
    current_c: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.CURRENT,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
        min: 0,
        max: 1000,
      },
    },
    current_heating_setpoint: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
        type: DEVICE_FEATURE_TYPES.THERMOSTAT.TARGET_TEMPERATURE,
        min: 5,
        max: 40,
      },
    },
    current_phase_b: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.CURRENT,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
        min: 0,
        max: 1000,
      },
    },
    current_phase_c: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.CURRENT,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
        min: 0,
        max: 1000,
      },
    },
    cpu_temperature: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.DEVICE_TEMPERATURE_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.CELSIUS,
        min: -100,
        max: 150,
      },
    },
    device_temperature: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.DEVICE_TEMPERATURE_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.CELSIUS,
        min: -100,
        max: 150,
      },
    },
    eco2: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.CO2_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.PPM,
      },
    },
    energy: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.ENERGY,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
      },
    },
    energy_a: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.ENERGY,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
      },
    },
    energy_b: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.ENERGY,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
      },
    },
    energy_c: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.ENERGY,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
      },
    },
    energy_produced_a: PRODUCTION_INDEX_FEATURE,
    energy_produced_b: PRODUCTION_INDEX_FEATURE,
    energy_produced_c: PRODUCTION_INDEX_FEATURE,
    gas: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SMOKE_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
      },
    },
    // Smoke concentration measured in the detection chamber, e.g. Heiman HS1SA-E-PLUS.
    // Its unit is not the same on every detector (dB/m, %ft OBS...) and is published by the
    // device itself, in the "smoke_unit" expose: none of them is a Gladys unit, so the
    // measurement is kept unit-less.
    // https://www.zigbee2mqtt.io/devices/HS1SA-E-PLUS.html
    smoke_level: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SMOKE_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        min: 0,
        max: 100,
      },
    },
    humidity: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.HUMIDITY_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.PERCENT,
        min: 0,
        max: 100,
      },
    },
    illuminance_lux: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.LIGHT_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.LUX,
        min: 0,
        max: 100000,
      },
    },
    illuminance: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.LIGHT_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.LUX,
        min: 0,
        max: 100000,
      },
    },
    local_temperature: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.TEMPERATURE_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.CELSIUS,
        min: -100,
        max: 150,
      },
    },
    linkquality: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SIGNAL,
        type: DEVICE_FEATURE_TYPES.SIGNAL.QUALITY,
        min: 0,
        max: 5,
        forceOverride: true,
      },
    },
    occupied_cooling_setpoint: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
        type: DEVICE_FEATURE_TYPES.THERMOSTAT.TARGET_TEMPERATURE,
        min: 5,
        max: 40,
      },
    },
    occupied_heating_setpoint: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
        type: DEVICE_FEATURE_TYPES.THERMOSTAT.TARGET_TEMPERATURE,
        min: 5,
        max: 40,
      },
    },
    position: {
      types: {
        cover: {
          category: DEVICE_FEATURE_CATEGORIES.SHUTTER,
          type: DEVICE_FEATURE_TYPES.SHUTTER.POSITION,
          unit: DEVICE_FEATURE_UNITS.PERCENT,
        },
      },
    },
    power: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.POWER,
        unit: DEVICE_FEATURE_UNITS.WATT,
      },
    },
    power_a: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.POWER,
        unit: DEVICE_FEATURE_UNITS.WATT,
      },
    },
    power_b: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.POWER,
        unit: DEVICE_FEATURE_UNITS.WATT,
      },
    },
    power_c: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.POWER,
        unit: DEVICE_FEATURE_UNITS.WATT,
      },
    },
    power_ab: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.POWER,
        unit: DEVICE_FEATURE_UNITS.WATT,
      },
    },
    pressure: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.PRESSURE_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.HECTO_PASCAL,
      },
    },
    // Energy injected back to the grid, in total and per phase, e.g. Tuya SPM02V3
    // https://www.zigbee2mqtt.io/devices/SPM02V3.html
    produced_energy: PRODUCTION_INDEX_FEATURE,
    // External probe of a temperature/humidity sensor, e.g. Excellux ZG-105NTH
    // https://www.zigbee2mqtt.io/devices/ZG-105NTH.html
    // Tuya spells the same capability `temperature_probe`: both map to the same feature.
    probe_temperature: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.TEMPERATURE_SENSOR,
        type: DEVICE_FEATURE_TYPES.TEMPERATURE_SENSOR.PROBE,
        unit: DEVICE_FEATURE_UNITS.CELSIUS,
        min: -100,
        max: 150,
      },
    },
    rain_intensity: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.PRECIPITATION_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
        unit: DEVICE_FEATURE_UNITS.MILLI_VOLT,
      },
    },
    temperature: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.TEMPERATURE_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.CELSIUS,
        min: -100,
        max: 150,
      },
    },
    // Tuya's spelling of `probe_temperature`, e.g. TZ-ZT01_GA4
    // https://www.zigbee2mqtt.io/devices/TZ-ZT01_GA4.html
    temperature_probe: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.TEMPERATURE_SENSOR,
        type: DEVICE_FEATURE_TYPES.TEMPERATURE_SENSOR.PROBE,
        unit: DEVICE_FEATURE_UNITS.CELSIUS,
        min: -100,
        max: 150,
      },
    },
    unoccupied_cooling_setpoint: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
        type: DEVICE_FEATURE_TYPES.THERMOSTAT.TARGET_TEMPERATURE,
        min: 5,
        max: 40,
      },
    },
    unoccupied_heating_setpoint: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.THERMOSTAT,
        type: DEVICE_FEATURE_TYPES.THERMOSTAT.TARGET_TEMPERATURE,
        min: 5,
        max: 40,
      },
    },
    voltage: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.VOLTAGE,
        unit: DEVICE_FEATURE_UNITS.VOLT,
      },
    },
    voltage_a: SWITCH_VOLTAGE_FEATURE,
    voltage_b: SWITCH_VOLTAGE_FEATURE,
    voltage_c: SWITCH_VOLTAGE_FEATURE,
    voltage_phase_b: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.VOLTAGE,
        unit: DEVICE_FEATURE_UNITS.VOLT,
      },
    },
    voltage_phase_c: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.VOLTAGE,
        unit: DEVICE_FEATURE_UNITS.VOLT,
      },
    },
    // Lixee TIC Device
    EAST: {
      feature: {
        name: 'Energie active soutirée totale',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EAST,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    EAIT: {
      feature: {
        name: 'Energie active injectée totale',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EAIT,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    EASF01: {
      feature: {
        name: 'Energie active soutirée Fournisseur Index 01',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EASF01,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    EASF02: {
      feature: {
        name: 'Energie active soutirée Fournisseur Index 02',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EASF02,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    EASF03: {
      feature: {
        name: 'Energie active soutirée Fournisseur Index 03',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EASF03,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    EASF04: {
      feature: {
        name: 'Energie active soutirée Fournisseur Index 04',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EASF04,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    EASF05: {
      feature: {
        name: 'Energie active soutirée Fournisseur Index 05',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EASF05,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    EASF06: {
      feature: {
        name: 'Energie active soutirée Fournisseur Index 06',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EASF06,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    EASF07: {
      feature: {
        name: 'Energie active soutirée Fournisseur Index 07',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EASF07,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    EASF08: {
      feature: {
        name: 'Energie active soutirée Fournisseur Index 08',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EASF08,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    EASF09: {
      feature: {
        name: 'Energie active soutirée Fournisseur Index 09',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EASF09,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    EASF10: {
      feature: {
        name: 'Energie active soutirée Fournisseur Index 10',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EASF10,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    PREF: {
      feature: {
        name: 'Puissance apparente de référence',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.PREF,
        unit: DEVICE_FEATURE_UNITS.KILOVOLT_AMPERE,
      },
    },
    PCOUP: {
      feature: {
        name: 'Puissance apparente de coupure',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.PCOUP,
        unit: DEVICE_FEATURE_UNITS.KILOVOLT_AMPERE,
      },
    },
    VTIC: {
      feature: {
        name: 'Version de la TIC',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.VTIC,
      },
    },
    CCASN: {
      feature: {
        name: 'Point n de la courbe de charge active soutirée',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.CCASN,
        unit: DEVICE_FEATURE_UNITS.WATT,
      },
    },
    'CCASN-1': {
      feature: {
        name: 'Point n-1 de la courbe de charge active soutirée',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.CCASN_1,
        unit: DEVICE_FEATURE_UNITS.WATT,
      },
    },
    UMOY1: {
      feature: {
        name: 'Tension moyenne Phase 1',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.UMOY1,
        unit: DEVICE_FEATURE_UNITS.VOLT,
      },
    },
    UMOY2: {
      feature: {
        name: 'Tension moyenne Phase 2',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.UMOY2,
        unit: DEVICE_FEATURE_UNITS.VOLT,
      },
    },
    UMOY3: {
      feature: {
        name: 'Tension moyenne Phase 3',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.UMOY2,
        unit: DEVICE_FEATURE_UNITS.VOLT,
      },
    },
    ERQ1: {
      feature: {
        name: 'Energie réactive Q1',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.ERQ1,
        unit: DEVICE_FEATURE_UNITS.VOLT_AMPERE_REACTIVE,
      },
    },
    ERQ2: {
      feature: {
        name: 'Energie réactive Q2',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.ERQ2,
        unit: DEVICE_FEATURE_UNITS.VOLT_AMPERE_REACTIVE,
      },
    },
    ERQ3: {
      feature: {
        name: 'Energie réactive Q3',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.ERQ3,
        unit: DEVICE_FEATURE_UNITS.VOLT_AMPERE_REACTIVE,
      },
    },
    ERQ4: {
      feature: {
        name: 'Energie réactive Q4',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.ERQ4,
        unit: DEVICE_FEATURE_UNITS.VOLT_AMPERE_REACTIVE,
      },
    },
    IRMS1: {
      feature: {
        name: 'Courant efficace Phase 1',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.IRMS1,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
      },
    },
    IRMS2: {
      feature: {
        name: 'Courant efficace Phase 2',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.IRMS2,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
      },
    },
    IRMS3: {
      feature: {
        name: 'Courant efficace Phase 3',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.IRMS3,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
      },
    },
    URMS1: {
      feature: {
        name: 'Tension efficace Phase 1',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.URMS1,
        unit: DEVICE_FEATURE_UNITS.VOLT,
      },
    },
    URMS2: {
      feature: {
        name: 'Tension efficace Phase 2',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.URMS2,
        unit: DEVICE_FEATURE_UNITS.VOLT,
      },
    },
    URMS3: {
      feature: {
        name: 'Tension efficace Phase 3',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.URMS3,
        unit: DEVICE_FEATURE_UNITS.VOLT,
      },
    },
    EASD01: {
      feature: {
        name: 'Energie active soutirée Distributeur Index 01',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EASD01,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    EASD02: {
      feature: {
        name: 'Energie active soutirée Distributeur Index 02',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EASD02,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    EASD03: {
      feature: {
        name: 'Energie active soutirée Distributeur Index 03',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EASD03,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    EASD04: {
      feature: {
        name: 'Energie active soutirée Distributeur Index 04',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EASD04,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    NTARF: {
      feature: {
        name: "Numéro de l'index tarifaire en cours",
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.NTARF,
      },
    },
    CCAIN: {
      feature: {
        name: 'Point n de la courbe de charge active injectée',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.CCAIN,
        unit: DEVICE_FEATURE_UNITS.WATT,
      },
    },
    'CCAIN-1': {
      feature: {
        name: 'Point n-1 de la courbe de charge active injectée',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.CCAIN_1,
        unit: DEVICE_FEATURE_UNITS.WATT,
      },
    },
    SINSTI: {
      feature: {
        name: 'Puissance apparente instantanée injectée',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.SINSTI,
        unit: DEVICE_FEATURE_UNITS.VOLT_AMPERE,
      },
    },
    SMAXIN: {
      feature: {
        name: 'Puissance apparente maximale injectée n',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.SMAXIN,
        unit: DEVICE_FEATURE_UNITS.VOLT_AMPERE,
      },
    },
    'SMAXIN-1': {
      feature: {
        name: 'Puissance apparente maximale injectée n-1',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.SMAXIN_1,
        unit: DEVICE_FEATURE_UNITS.VOLT_AMPERE,
      },
    },
    RELAIS: {
      feature: {
        name: 'Relais',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.BINARY,
      },
    },
    // Apparent power of a ZLinky_TIC in standard mode, one entry per TIC label.
    // Zigbee2mqtt renamed the SMAXN labels to SMAXSN, so both spellings are
    // mapped to the same features: the feature type stored in the database
    // does not change. On a three-phase meter, SINSTS is the three-phase total
    // and SINSTS1/2/3 are the phases; on a single-phase meter, only SINSTS,
    // SMAXSN and SMAXSN-1 exist.
    // https://www.zigbee2mqtt.io/devices/ZLinky_TIC.html
    SMAXN: ZLINKY_APPARENT_POWER_FEATURES.SMAXN,
    SMAXSN: ZLINKY_APPARENT_POWER_FEATURES.SMAXN,
    SMAXN1: ZLINKY_APPARENT_POWER_FEATURES.SMAXN1,
    SMAXSN1: ZLINKY_APPARENT_POWER_FEATURES.SMAXN1,
    SMAXN2: ZLINKY_APPARENT_POWER_FEATURES.SMAXN2,
    SMAXSN2: ZLINKY_APPARENT_POWER_FEATURES.SMAXN2,
    SMAXN3: ZLINKY_APPARENT_POWER_FEATURES.SMAXN3,
    SMAXSN3: ZLINKY_APPARENT_POWER_FEATURES.SMAXN3,
    SINSTS: ZLINKY_APPARENT_POWER_FEATURES.SINSTS,
    SINSTS1: ZLINKY_APPARENT_POWER_FEATURES.SINSTS1,
    SINSTS2: ZLINKY_APPARENT_POWER_FEATURES.SINSTS2,
    SINSTS3: ZLINKY_APPARENT_POWER_FEATURES.SINSTS3,
    'SMAXN-1': ZLINKY_APPARENT_POWER_FEATURES.SMAXN_1,
    'SMAXSN-1': ZLINKY_APPARENT_POWER_FEATURES.SMAXN_1,
    'SMAXN1-1': ZLINKY_APPARENT_POWER_FEATURES.SMAXN1_1,
    'SMAXSN1-1': ZLINKY_APPARENT_POWER_FEATURES.SMAXN1_1,
    'SMAXN2-1': ZLINKY_APPARENT_POWER_FEATURES.SMAXN2_1,
    'SMAXSN2-1': ZLINKY_APPARENT_POWER_FEATURES.SMAXN2_1,
    'SMAXN3-1': ZLINKY_APPARENT_POWER_FEATURES.SMAXN3_1,
    'SMAXSN3-1': ZLINKY_APPARENT_POWER_FEATURES.SMAXN3_1,
    HHPHC: {
      feature: {
        name: 'Horaire Heures Pleines Heures Creuses',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.HHPHC,
      },
    },
    // Currents of a ZLinky_TIC in historic mode: a single-phase meter exposes
    // IMAX / IINST, a three-phase meter exposes IMAX1/2/3 and IINST1/2/3.
    // https://www.zigbee2mqtt.io/devices/ZLinky_TIC.html
    IMAX: {
      feature: {
        name: 'Intensité maximale',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.IMAX,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
      },
    },
    IMAX1: {
      feature: {
        name: 'Intensité maximale Phase 1',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.IMAX1,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
      },
    },
    IMAX2: {
      feature: {
        name: 'Intensité maximale Phase 2',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.IMAX2,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
      },
    },
    IMAX3: {
      feature: {
        name: 'Intensité maximale Phase 3',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.IMAX3,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
      },
    },
    ADPS: {
      feature: {
        name: 'Avertissement de dépassement de puissance souscrite',
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.ADPS,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
      },
    },
    ADIR1: {
      feature: {
        name: "Avertissement de dépassement d'intensité Phase 1",
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.ADIR1,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
      },
    },
    ADIR2: {
      feature: {
        name: "Avertissement de dépassement d'intensité Phase 2",
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.ADIR2,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
      },
    },
    ADIR3: {
      feature: {
        name: "Avertissement de dépassement d'intensité Phase 3",
        category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
        type: DEVICE_FEATURE_TYPES.TELEINFORMATION.ADIR3,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
      },
    },
    BASE: {
      feature: {
        name: 'Index',
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.INDEX,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    ISOUSC: {
      feature: {
        name: 'Intensité souscrite',
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.CURRENT,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
        min: 0,
        max: 1000000,
      },
    },
    HCHC: {
      feature: {
        name: 'Heures Creuses',
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.INDEX,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    HCHP: {
      feature: {
        name: 'Heures Pleines',
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.INDEX,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    BBRHCJB: {
      feature: {
        name: 'Heures Creuses Jours Bleus',
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.INDEX,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    BBRHPJB: {
      feature: {
        name: 'Heures Pleines Jours Bleus',
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.INDEX,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    BBRHCJW: {
      feature: {
        name: 'Heures Creuses Jours Blancs',
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.INDEX,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    BBRHPJW: {
      feature: {
        name: 'Heures Pleines Jours Blancs',
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.INDEX,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    BBRHCJR: {
      feature: {
        name: 'Heures Creuses Jours Rouges',
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.INDEX,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    BBRHPJR: {
      feature: {
        name: 'Heures Pleines Jours Rouges',
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.INDEX,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: 1000000,
      },
    },
    IINST: {
      feature: {
        name: 'Intensité instantanée',
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.CURRENT,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
      },
    },
    IINST1: {
      feature: {
        name: 'Intensité instantanée Phase 1',
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.CURRENT,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
      },
    },
    IINST2: {
      feature: {
        name: 'Intensité instantanée Phase 2',
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.CURRENT,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
      },
    },
    IINST3: {
      feature: {
        name: 'Intensité instantanée Phase 3',
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.CURRENT,
        unit: DEVICE_FEATURE_UNITS.AMPERE,
      },
    },
    PMAX: {
      feature: {
        name: 'Puissance maximale triphasée atteinte',
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.POWER,
        unit: DEVICE_FEATURE_UNITS.WATT,
      },
    },
    PAPP: {
      feature: {
        name: 'Puissance apparente',
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.POWER,
        unit: DEVICE_FEATURE_UNITS.VOLT_AMPERE,
      },
    },
    // End of Lixee TIC device
    voc: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.VOC_SENSOR,
        type: DEVICE_FEATURE_TYPES.VOC_SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.PPB,
        min: 0,
        max: 5500,
      },
    },
    voc_index: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.VOC_INDEX_SENSOR,
        type: DEVICE_FEATURE_TYPES.VOC_INDEX_SENSOR.INTEGER,
        min: 1,
        max: 500,
      },
    },
    soil_moisture: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.SOIL_MOISTURE_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.PERCENT,
        min: 0,
        max: 100,
      },
    },
    pm25: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.PM25_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.MICROGRAM_PER_CUBIC_METER,
        min: 0,
        max: 999,
      },
    },
    pm10: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.PM10_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.MICROGRAM_PER_CUBIC_METER,
        min: 0,
        max: 999,
      },
    },
    formaldehyd: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.FORMALDEHYD_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.MICROGRAM_PER_CUBIC_METER,
        min: 0,
        max: 1000000,
      },
    },
    angle_x: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.VIBRATION_SENSOR,
        type: DEVICE_FEATURE_TYPES.VIBRATION_SENSOR.ANGLE_X,
        unit: DEVICE_FEATURE_UNITS.DEGREE,
        min: -90,
        max: 90,
      },
    },
    angle_y: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.VIBRATION_SENSOR,
        type: DEVICE_FEATURE_TYPES.VIBRATION_SENSOR.ANGLE_Y,
        unit: DEVICE_FEATURE_UNITS.DEGREE,
        min: -90,
        max: 90,
      },
    },
    angle_z: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.VIBRATION_SENSOR,
        type: DEVICE_FEATURE_TYPES.VIBRATION_SENSOR.ANGLE_Z,
        unit: DEVICE_FEATURE_UNITS.DEGREE,
        min: -90,
        max: 90,
      },
    },
    liquid_depth: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.LEVEL_SENSOR,
        type: DEVICE_FEATURE_TYPES.LEVEL_SENSOR.LIQUID_DEPTH,
        unit: DEVICE_FEATURE_UNITS.M,
        min: 0,
        max: 1000,
      },
    },
    liquid_level_percent: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.LEVEL_SENSOR,
        type: DEVICE_FEATURE_TYPES.LEVEL_SENSOR.LIQUID_LEVEL_PERCENT,
        unit: DEVICE_FEATURE_UNITS.PERCENT,
        min: 0,
        max: 100,
      },
    },
    // SONOFF SWV water valve
    // https://www.zigbee2mqtt.io/devices/SWV.html
    flow: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.WATER_VALVE,
        type: DEVICE_FEATURE_TYPES.WATER_VALVE.FLOW,
        unit: DEVICE_FEATURE_UNITS.CUBIC_METER_PER_HOUR,
        min: 0,
        max: 100,
      },
    },
    real_time_irrigation_duration: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.WATER_VALVE,
        type: DEVICE_FEATURE_TYPES.WATER_VALVE.REAL_TIME_IRRIGATION_DURATION,
        unit: DEVICE_FEATURE_UNITS.SECONDS,
        min: 0,
        max: 86400,
      },
    },
    real_time_irrigation_volume: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.WATER_VALVE,
        type: DEVICE_FEATURE_TYPES.WATER_VALVE.REAL_TIME_IRRIGATION_VOLUME,
        unit: DEVICE_FEATURE_UNITS.LITER,
        min: 0,
        max: 1000000,
      },
    },
    daily_irrigation_volume: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.WATER_VALVE,
        type: DEVICE_FEATURE_TYPES.WATER_VALVE.DAILY_IRRIGATION_VOLUME,
        unit: DEVICE_FEATURE_UNITS.LITER,
        min: 0,
        max: 1000000,
      },
    },
    // Water meters, with or without a valve
    // https://www.zigbee2mqtt.io/devices/TS0601_water_meter.html
    // https://www.zigbee2mqtt.io/devices/TS0601_water_valve.html
    water_consumed: WATER_VOLUME_FEATURE,
    reverse_water_consumed: WATER_VOLUME_FEATURE,
    month_consumption: WATER_VOLUME_FEATURE,
    daily_consumption: WATER_VOLUME_FEATURE,
    flow_rate: {
      feature: {
        category: DEVICE_FEATURE_CATEGORIES.FLOW_SENSOR,
        type: DEVICE_FEATURE_TYPES.FLOW_SENSOR.DECIMAL,
        unit: DEVICE_FEATURE_UNITS.CUBIC_METER_PER_HOUR,
        min: 0,
        max: 100,
      },
    },
  },
};

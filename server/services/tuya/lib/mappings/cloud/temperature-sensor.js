const {
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_UNITS,
} = require('../../../../../utils/constants');

module.exports = {
  // Settings of the sensor itself (display unit, alarm thresholds, alarm state),
  // not measurements: they are not exposed as Gladys features.
  ignoredCodes: ['temp_unit_convert', 'maxtemp_set', 'minitemp_set', 'temp_alarm'],
  va_temperature: {
    name: 'Temperature',
    category: DEVICE_FEATURE_CATEGORIES.TEMPERATURE_SENSOR,
    type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
    unit: DEVICE_FEATURE_UNITS.CELSIUS,
  },
};

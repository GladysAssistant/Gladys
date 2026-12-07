const { DEVICE_FEATURE_UNITS } = require('../../../utils/constants');
const { normalize } = require('../../../utils/device');
const {
  intToRgb,
  rgbToHsb,
  hsbToRgb,
  rgbToInt,
  xyToInt,
  kelvinToRGB,
  miredToKelvin,
} = require('../../../utils/colors');
const { fahrenheitToCelsius } = require('../../../utils/units');
const { AIR_QUALITY, BAT_CHARGE_LEVEL, WHITE_MAX_DUV } = require('./constants');

// Matter ranges, from the cluster specifications.
const LEVEL_MIN = 1;
const LEVEL_MAX = 254;
const MIREDS_MIN = 153;
const MIREDS_MAX = 500;
const HUE_SATURATION_MAX = 254;
const PERCENT_100THS_MAX = 10000;
const XY_MAX = 65536;
const ILLUMINANCE_MAX = 65534;
const INT16_MAX = 32767;
const KELVIN_OFFSET = 273.15;

// Factors to hectopascals, which is the unit of the Matter pressure attribute (0.1 kPa).
const TO_HECTOPASCAL = {
  [DEVICE_FEATURE_UNITS.PASCAL]: 0.01,
  [DEVICE_FEATURE_UNITS.HECTO_PASCAL]: 1,
  [DEVICE_FEATURE_UNITS.MILLIBAR]: 1,
  [DEVICE_FEATURE_UNITS.KILO_PASCAL]: 10,
  [DEVICE_FEATURE_UNITS.BAR]: 1000,
  [DEVICE_FEATURE_UNITS.PSI]: 68.9476,
};

const LOW_BATTERY = 20;
const CRITICAL_BATTERY = 10;

/**
 * @description Tell if a value is a usable number.
 * @param {any} value - Value to test.
 * @returns {boolean} True for a finite number.
 * @example
 * isNumber(12); // true
 */
function isNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * @description Keep a number inside a range.
 * @param {number} value - Value to bound.
 * @param {number} min - Lower bound.
 * @param {number} max - Upper bound.
 * @returns {number} The bounded value.
 * @example
 * clamp(300, 0, 254); // 254
 */
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * @description Read the range of a Gladys feature, 0 to 100 when it does not declare one.
 * @param {object} feature - Gladys feature.
 * @returns {Array<number>} Its min and max.
 * @example
 * featureRange({ min: 0, max: 255 }); // [0, 255]
 */
function featureRange(feature) {
  const min = isNumber(feature.min) ? feature.min : 0;
  const max = isNumber(feature.max) ? feature.max : 100;
  return [min, max];
}

/**
 * @description Convert a Gladys brightness to a Matter level.
 * @param {number} value - Gladys brightness.
 * @param {object} feature - Gladys brightness feature.
 * @returns {number} Matter level, 1 to 254.
 * @example
 * toLevel(50, { min: 0, max: 100 }); // 128
 */
function toLevel(value, feature) {
  const [min, max] = featureRange(feature);
  return Math.round(normalize(value, min, max, LEVEL_MIN, LEVEL_MAX));
}

/**
 * @description Convert a Matter level to a Gladys brightness.
 * @param {number} level - Matter level, 1 to 254.
 * @param {object} feature - Gladys brightness feature.
 * @returns {number} Gladys brightness.
 * @example
 * fromLevel(254, { min: 0, max: 100 }); // 100
 */
function fromLevel(level, feature) {
  const [min, max] = featureRange(feature);
  return Math.round(normalize(level, LEVEL_MIN, LEVEL_MAX, min, max));
}

// Colour temperatures in mireds stay far below this value (1000 mireds is a 1000 K candle light),
// those in kelvin far above it (2000 K for the warmest white bulbs).
const KELVIN_THRESHOLD = 1000;
// The coldest whites lights make stay above this many mireds (10000 K): a range starting below it
// is not in mireds, but an abstract scale such as 0 to 1000 or a percentage.
const MIREDS_LOWEST = 100;

/**
 * @description Tell if a Gladys colour temperature feature is in kelvin. Most integrations give a
 * mired range (zigbee2mqtt, Philips Hue, Tasmota) or a percentage, but some give kelvin (MQTT Home
 * Assistant discovery lights with color_temp_kelvin), without always declaring the unit: a range
 * going over 1000 can only be kelvin.
 * @param {object} feature - Gladys colour temperature feature.
 * @returns {boolean} True when the feature is in kelvin.
 * @example
 * isKelvin({ min: 2000, max: 6535 }); // true
 */
function isKelvin(feature) {
  return feature.unit === DEVICE_FEATURE_UNITS.KELVIN || (isNumber(feature.max) && feature.max > KELVIN_THRESHOLD);
}

/**
 * @description Tell if a Gladys colour temperature feature is in mireds: the range of the lamp,
 * such as 250 to 454 for many IKEA bulbs, as zigbee2mqtt, Philips Hue, Tasmota or MQTT give it.
 * Matter colour temperatures are in mireds too, so the values are passed through.
 * @param {object} feature - Gladys colour temperature feature.
 * @returns {boolean} True when the feature is in mireds.
 * @example
 * isMireds({ min: 250, max: 454 }); // true
 */
function isMireds(feature) {
  return (
    !isKelvin(feature) &&
    feature.unit !== DEVICE_FEATURE_UNITS.PERCENT &&
    isNumber(feature.min) &&
    isNumber(feature.max) &&
    feature.min >= MIREDS_LOWEST &&
    feature.min < feature.max
  );
}

/**
 * @description Give the range of colour temperatures, in mireds, a light can make: Matter apps
 * only offer the whites in it. A feature in mireds or kelvin gives its own range; any other scale
 * is spread over 153 to 500 mireds (6500 K to 2000 K).
 * @param {object} feature - Gladys colour temperature feature.
 * @returns {Array<number>} The lowest (coldest) and highest (warmest) mireds.
 * @example
 * miredsRange({ min: 2000, max: 6535 }); // [153, 500]
 */
function miredsRange(feature) {
  if (isMireds(feature)) {
    return [feature.min, feature.max];
  }
  const [min, max] = featureRange(feature);
  // Rounded outwards, so that the whole range of the lamp is offered.
  if (isKelvin(feature) && min > 0 && min < max) {
    return [Math.floor(1e6 / max), Math.ceil(1e6 / min)];
  }
  return [MIREDS_MIN, MIREDS_MAX];
}

/**
 * @description Convert a Gladys colour temperature to Matter mireds. In mireds, the value is passed
 * through; in kelvin, the low end of the range is the warmest white and the value is converted
 * exactly. Otherwise the low end of the Gladys range is the coldest white, as for mireds and as for
 * the HomeKit bridge.
 * @param {number} value - Gladys colour temperature.
 * @param {object} feature - Gladys colour temperature feature.
 * @returns {number} Mireds, within the range of the light (see miredsRange).
 * @example
 * toMireds(0, { min: 0, max: 100 }); // 153
 * toMireds(2000, { min: 2000, max: 6535 }); // 500
 * toMireds(370, { min: 250, max: 454 }); // 370
 */
function toMireds(value, feature) {
  const [lowest, highest] = miredsRange(feature);
  if (isMireds(feature)) {
    return clamp(Math.round(value), lowest, highest);
  }
  if (isKelvin(feature)) {
    return value > 0 ? clamp(Math.round(1e6 / value), lowest, highest) : lowest;
  }
  const [min, max] = featureRange(feature);
  return Math.round(normalize(value, min, max, MIREDS_MIN, MIREDS_MAX));
}

/**
 * @description Convert Matter mireds to a Gladys colour temperature.
 * @param {number} mireds - Mireds.
 * @param {object} feature - Gladys colour temperature feature.
 * @returns {number} Gladys colour temperature.
 * @example
 * fromMireds(500, { min: 0, max: 100 }); // 100
 * fromMireds(500, { min: 2000, max: 6535 }); // 2000
 * fromMireds(370, { min: 250, max: 454 }); // 370
 */
function fromMireds(mireds, feature) {
  const [min, max] = featureRange(feature);
  if (isMireds(feature)) {
    return clamp(Math.round(mireds), min, max);
  }
  if (isKelvin(feature)) {
    const [lowest, highest] = miredsRange(feature);
    return clamp(Math.round(1e6 / clamp(mireds, lowest, highest)), min, max);
  }
  return Math.round(normalize(mireds, MIREDS_MIN, MIREDS_MAX, min, max));
}

/**
 * @description Convert a Gladys colour (RGB integer) to Matter hue and saturation.
 * @param {number} color - RGB integer.
 * @returns {object} Matter currentHue and currentSaturation, 0 to 254.
 * @example
 * colorToHueSaturation(0xff0000); // { currentHue: 0, currentSaturation: 254 }
 */
function colorToHueSaturation(color) {
  const [hue, saturation] = rgbToHsb(intToRgb(color));
  return {
    currentHue: Math.round((hue * HUE_SATURATION_MAX) / 360),
    currentSaturation: Math.round((saturation * HUE_SATURATION_MAX) / 100),
  };
}

/**
 * @description Convert Matter hue and saturation to a Gladys colour, at full brightness: the
 * brightness lives on its own feature.
 * @param {number} hue - Matter hue, 0 to 254.
 * @param {number} saturation - Matter saturation, 0 to 254.
 * @returns {number} RGB integer.
 * @example
 * hueSaturationToColor(0, 254); // 0xff0000
 */
function hueSaturationToColor(hue, saturation) {
  return rgbToInt(hsbToRgb([(hue * 360) / HUE_SATURATION_MAX, (saturation * 100) / HUE_SATURATION_MAX, 100]));
}

/**
 * @description Convert a Matter colour temperature to the Gladys colour of a white of that
 * temperature, for a colour light that has no colour temperature feature of its own.
 * @param {number} mireds - Matter colour temperature, in mireds.
 * @returns {number|null} RGB integer, or null when the temperature is unknown.
 * @example
 * miredsToColor(370); // a warm white
 */
function miredsToColor(mireds) {
  if (!isNumber(mireds) || mireds <= 0) {
    return null;
  }
  const kelvin = miredToKelvin(clamp(mireds, MIREDS_MIN, MIREDS_MAX));
  return rgbToInt(kelvinToRGB(kelvin).map((channel) => clamp(channel, 0, 255)));
}

// Linear RGB to CIE XYZ: the inverse of the matrix xyToInt (server/utils/colors.js) applies, so that a
// Gladys colour goes back to the chromaticity it was made from.
const RGB_TO_XYZ = [
  [0.664512, 0.154324, 0.162028],
  [0.283882, 0.668434, 0.047686],
  [0.000088, 0.07231, 0.986039],
];

/**
 * @description Undo the sRGB gamma correction xyToInt applies to a channel.
 * @param {number} channel - Channel of a Gladys colour, 0 to 255.
 * @returns {number} Linear channel, 0 to 1.
 * @example
 * linearChannel(255); // 1
 */
function linearChannel(channel) {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/**
 * @description Convert CIE 1931 xy coordinates to CIE 1960 uv, where distances to the whites are
 * measured.
 * @param {object} xy - The CIE 1931 coordinates, x and y.
 * @returns {object} The CIE 1960 coordinates, u and v.
 * @example
 * xyToUv({ x: 0.3127, y: 0.329 });
 */
function xyToUv(xy) {
  const denominator = -2 * xy.x + 12 * xy.y + 3;
  return { u: (4 * xy.x) / denominator, v: (6 * xy.y) / denominator };
}

/**
 * @description The white of a colour temperature, on the Planckian locus, in CIE 1931 xy: the cubic
 * spline approximation of Kim et al., valid from 1667 K to 25000 K.
 * @param {number} kelvin - Colour temperature, in kelvin.
 * @returns {object} The CIE 1931 coordinates of that white, x and y.
 * @example
 * planckianXy(2700);
 */
function planckianXy(kelvin) {
  const t = 1000 / kelvin;
  const x =
    kelvin <= 4000
      ? -0.2661239 * t ** 3 - 0.2343589 * t ** 2 + 0.8776956 * t + 0.17991
      : -3.0258469 * t ** 3 + 2.1070379 * t ** 2 + 0.2226347 * t + 0.24039;
  let y;
  if (kelvin <= 2222) {
    y = -1.1063814 * x ** 3 - 1.3481102 * x ** 2 + 2.18555832 * x - 0.20219683;
  } else if (kelvin <= 4000) {
    y = -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867;
  } else {
    y = 3.081758 * x ** 3 - 5.8733867 * x ** 2 + 3.75112997 * x - 0.37001483;
  }
  return { x, y };
}

// The whites from 40 to 600 mireds (25000 K to 1667 K, the range of the approximation), in CIE 1960 uv.
const PLANCKIAN_LOCUS = [];
for (let mireds = 40; mireds <= 600; mireds += 5) {
  PLANCKIAN_LOCUS.push(xyToUv(planckianXy(1e6 / mireds)));
}

/**
 * @description Distance from a point to a segment, in CIE 1960 uv.
 * @param {object} point - The point, u and v.
 * @param {object} start - First end of the segment.
 * @param {object} end - Second end of the segment.
 * @returns {number} The distance.
 * @example
 * distanceToSegment({ u: 0.2, v: 0.3 }, PLANCKIAN_LOCUS[0], PLANCKIAN_LOCUS[1]);
 */
function distanceToSegment(point, start, end) {
  const du = end.u - start.u;
  const dv = end.v - start.v;
  const along = clamp(((point.u - start.u) * du + (point.v - start.v) * dv) / (du * du + dv * dv), 0, 1);
  return Math.hypot(point.u - (start.u + along * du), point.v - (start.v + along * dv));
}

/**
 * @description Tell if a Gladys colour is a white: close enough to the Planckian locus to be the
 * colour a light reports for a colour temperature (see WHITE_MAX_DUV).
 * @param {number} color - RGB integer.
 * @returns {boolean} True for a white.
 * @example
 * isNearWhite(0xffcd74); // true, the colour zigbee2mqtt reports for 375 mireds
 */
function isNearWhite(color) {
  if (!isNumber(color)) {
    return false;
  }
  const [red, green, blue] = intToRgb(color).map(linearChannel);
  const [X, Y, Z] = RGB_TO_XYZ.map(([r, g, b]) => r * red + g * green + b * blue);
  const sum = X + Y + Z;
  // Black has no chromaticity.
  if (sum === 0) {
    return false;
  }
  const point = xyToUv({ x: X / sum, y: Y / sum });
  let distance = Infinity;
  for (let i = 1; i < PLANCKIAN_LOCUS.length; i += 1) {
    distance = Math.min(distance, distanceToSegment(point, PLANCKIAN_LOCUS[i - 1], PLANCKIAN_LOCUS[i]));
  }
  return distance <= WHITE_MAX_DUV;
}

/**
 * @description Convert Matter CIE xy coordinates to a Gladys colour.
 * @param {number} x - Matter currentX, 0 to 65536.
 * @param {number} y - Matter currentY, 0 to 65536.
 * @returns {number|null} RGB integer, or null for a y of zero which has no colour.
 * @example
 * xyToColor(45940, 19595);
 */
function xyToColor(x, y) {
  if (!y) {
    return null;
  }
  return xyToInt(x / XY_MAX, y / XY_MAX);
}

/**
 * @description Convert a Gladys cover position to a Matter lift position. Gladys counts the top of
 * its range as open, Matter counts 0 as open and 10000 as closed.
 * @param {number} value - Gladys position.
 * @param {object} feature - Gladys position feature.
 * @returns {number} Matter position in hundredths of a percent.
 * @example
 * toLiftPercent100ths(100, { min: 0, max: 100 }); // 0
 */
function toLiftPercent100ths(value, feature) {
  const [min, max] = featureRange(feature);
  return Math.round(normalize(value, min, max, PERCENT_100THS_MAX, 0));
}

/**
 * @description Convert a Matter lift position to a Gladys cover position.
 * @param {number} percent100ths - Matter position, 0 (open) to 10000 (closed).
 * @param {object} feature - Gladys position feature.
 * @returns {number} Gladys position.
 * @example
 * fromLiftPercent100ths(0, { min: 0, max: 100 }); // 100
 */
function fromLiftPercent100ths(percent100ths, feature) {
  const [min, max] = featureRange(feature);
  return Math.round(normalize(percent100ths, PERCENT_100THS_MAX, 0, min, max));
}

/**
 * @description Convert a Gladys temperature to the Matter measured value (hundredths of °C).
 * @param {number} value - Gladys temperature.
 * @param {string} unit - Gladys unit of the feature.
 * @returns {number} Hundredths of a degree Celsius.
 * @example
 * toCelsius100ths(21.5, 'celsius'); // 2150
 */
function toCelsius100ths(value, unit) {
  let celsius = value;
  if (unit === DEVICE_FEATURE_UNITS.FAHRENHEIT) {
    celsius = fahrenheitToCelsius(value);
  } else if (unit === DEVICE_FEATURE_UNITS.KELVIN) {
    celsius = value - KELVIN_OFFSET;
  }
  return clamp(Math.round(celsius * 100), -27315, INT16_MAX);
}

/**
 * @description Convert a Gladys relative humidity to the Matter measured value.
 * @param {number} value - Humidity in percent.
 * @returns {number} Hundredths of a percent.
 * @example
 * toHumidity100ths(45); // 4500
 */
function toHumidity100ths(value) {
  return clamp(Math.round(value * 100), 0, PERCENT_100THS_MAX);
}

/**
 * @description Convert lux to the logarithmic Matter illuminance value.
 * @param {number} lux - Illuminance in lux.
 * @returns {number} 10000 * log10(lux) + 1, or 0 in the dark.
 * @example
 * luxToIlluminance(1); // 1
 */
function luxToIlluminance(lux) {
  if (lux <= 0) {
    return 0;
  }
  return clamp(Math.round(10000 * Math.log10(lux) + 1), 1, ILLUMINANCE_MAX);
}

/**
 * @description Convert a Gladys pressure to the Matter measured value (0.1 kPa, that is hPa).
 * @param {number} value - Gladys pressure.
 * @param {string} unit - Gladys unit of the feature, hPa when missing or unknown.
 * @returns {number} Pressure in hectopascals.
 * @example
 * toPressure(1, 'bar'); // 1000
 */
function toPressure(value, unit) {
  const factor = TO_HECTOPASCAL[unit] || 1;
  return clamp(Math.round(value * factor), -INT16_MAX, INT16_MAX);
}

/**
 * @description Convert a Gladys battery level to the Matter PowerSource attributes.
 * @param {number} value - Battery level in percent.
 * @returns {object} The batPercentRemaining (half percents) and batChargeLevel attributes.
 * @example
 * toBattery(15); // { batPercentRemaining: 30, batChargeLevel: 1 }
 */
function toBattery(value) {
  let batChargeLevel = BAT_CHARGE_LEVEL.OK;
  if (value < CRITICAL_BATTERY) {
    batChargeLevel = BAT_CHARGE_LEVEL.CRITICAL;
  } else if (value < LOW_BATTERY) {
    batChargeLevel = BAT_CHARGE_LEVEL.WARNING;
  }
  return { batPercentRemaining: clamp(Math.round(value * 2), 0, 200), batChargeLevel };
}

// Upper bounds of each air quality level, from the WHO 2021 PM2.5 guideline steps and the usual
// indoor CO2 comfort levels. The first range a value falls under gives its level.
const PM25_LEVELS = [
  [15, AIR_QUALITY.GOOD],
  [25, AIR_QUALITY.FAIR],
  [37.5, AIR_QUALITY.MODERATE],
  [50, AIR_QUALITY.POOR],
  [75, AIR_QUALITY.VERY_POOR],
];
const CO2_LEVELS = [
  [800, AIR_QUALITY.GOOD],
  [1000, AIR_QUALITY.FAIR],
  [1500, AIR_QUALITY.MODERATE],
  [2000, AIR_QUALITY.POOR],
  [5000, AIR_QUALITY.VERY_POOR],
];

/**
 * @description Find the air quality level of a concentration.
 * @param {number} value - Concentration.
 * @param {Array} levels - Upper bounds and their level.
 * @returns {number} Matter AirQuality value.
 * @example
 * levelOf(10, PM25_LEVELS); // AIR_QUALITY.GOOD
 */
function levelOf(value, levels) {
  const found = levels.find(([bound]) => value < bound);
  return found ? found[1] : AIR_QUALITY.EXTREMELY_POOR;
}

/**
 * @description Derive the Matter air quality from the concentrations the device measures. Matter
 * apps show the AirQuality attribute first, and Gladys sensors only carry concentrations.
 * When several are known, the worst level wins: a room full of CO2 is not reported as good
 * because its air carries few particles.
 * @param {object} concentrations - Known concentrations.
 * @param {number} [concentrations.pm25] - PM2.5 in µg/m³.
 * @param {number} [concentrations.co2] - CO2 in ppm.
 * @returns {number} Matter AirQuality value.
 * @example
 * airQualityOf({ co2: 600 }); // AIR_QUALITY.GOOD
 */
function airQualityOf({ pm25, co2 }) {
  // The levels of AIR_QUALITY grow as the air gets worse, and UNKNOWN is the lowest.
  return Math.max(
    isNumber(pm25) ? levelOf(pm25, PM25_LEVELS) : AIR_QUALITY.UNKNOWN,
    isNumber(co2) ? levelOf(co2, CO2_LEVELS) : AIR_QUALITY.UNKNOWN,
  );
}

module.exports = {
  isKelvin,
  isNumber,
  clamp,
  toLevel,
  fromLevel,
  isMireds,
  miredsRange,
  toMireds,
  fromMireds,
  colorToHueSaturation,
  hueSaturationToColor,
  xyToColor,
  miredsToColor,
  isNearWhite,
  toLiftPercent100ths,
  fromLiftPercent100ths,
  toCelsius100ths,
  toHumidity100ths,
  luxToIlluminance,
  toPressure,
  toBattery,
  airQualityOf,
  MIREDS_MIN,
  MIREDS_MAX,
};

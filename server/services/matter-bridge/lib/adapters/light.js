const { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } = require('../../../../utils/constants');
const {
  isNumber,
  toLevel,
  fromLevel,
  miredsRange,
  toMireds,
  fromMireds,
  colorToHueSaturation,
  hueSaturationToColor,
  xyToColor,
  miredsToColor,
  isNearWhite,
  MIREDS_MIN,
  MIREDS_MAX,
} = require('../converters');
const { COLOR_MODE, COLOR_SYNC_WINDOW_MS } = require('../constants');
const { isFeature, isWritable, zipRoles } = require('./helpers');

const { LIGHT } = DEVICE_FEATURE_TYPES;

// Optional in the ColorControl cluster, but mandatory for the colour light device types.
const REMAINING_TIME = { attributes: { remainingTime: true } };

const HUE_SATURATION_MODE = {
  colorMode: COLOR_MODE.HUE_SATURATION,
  enhancedColorMode: COLOR_MODE.HUE_SATURATION,
};
const COLOR_TEMPERATURE_MODE = {
  colorMode: COLOR_MODE.COLOR_TEMPERATURE,
  enhancedColorMode: COLOR_MODE.COLOR_TEMPERATURE,
};

// When each light with a colour and a colour temperature last took a colour that is not a white, by
// the roles of the light (one object per light on the bridge, dropped with it).
const colorSetAt = new WeakMap();

/**
 * @description Remember that a light just took a colour that is not a white: a colour temperature
 * reported right after is the one its integration derived from that colour.
 * @param {object} roles - Features of the light, by role.
 * @example
 * markColorSet(roles);
 */
function markColorSet(roles) {
  colorSetAt.set(roles, Date.now());
}

/**
 * @description Tell if a light took a colour that is not a white within COLOR_SYNC_WINDOW_MS.
 * @param {object} roles - Features of the light, by role.
 * @returns {boolean} True when a colour temperature reported now is derived from that colour.
 * @example
 * colorJustSet(roles);
 */
function colorJustSet(roles) {
  const at = colorSetAt.get(roles);
  return at !== undefined && Date.now() - at < COLOR_SYNC_WINDOW_MS;
}

/**
 * @description Colour mode of a light with a colour and a colour temperature, when it is built. Its
 * colour is a white in white mode (see isNearWhite).
 * @param {number|null} color - Last colour of the light.
 * @param {number|null} temperature - Last colour temperature of the light.
 * @returns {number} One of COLOR_MODE.
 * @example
 * initialColorMode(0xff0000, 300); // COLOR_MODE.HUE_SATURATION
 */
function initialColorMode(color, temperature) {
  if (isNumber(color)) {
    return isNearWhite(color) ? COLOR_MODE.COLOR_TEMPERATURE : COLOR_MODE.HUE_SATURATION;
  }
  return isNumber(temperature) ? COLOR_MODE.COLOR_TEMPERATURE : COLOR_MODE.HUE_SATURATION;
}

/**
 * @description Pick the writable Gladys light features of a role. Matter apps set every attribute
 * of a light, so a read-only feature (a light reporting its state apart from the one it is told
 * to switch) is left out, and the writable one of the pair is used.
 * @param {Array} features - Unclaimed features of the device.
 * @param {string} type - Gladys light feature type.
 * @returns {Array} The matching features.
 * @example
 * lightFeatures(features, 'brightness');
 */
function lightFeatures(features, type) {
  return features.filter(
    (feature) => isFeature(feature, DEVICE_FEATURE_CATEGORIES.LIGHT, [type]) && isWritable(feature),
  );
}

/**
 * @description Choose the Matter light device type from the features the light has: the richer
 * the light, the more capable the Matter type, as the Matter device library defines them.
 * @param {object} matter - The matter.js modules.
 * @param {object} roles - Features of the light, by role.
 * @returns {object} The matter.js endpoint type.
 * @example
 * lightType(matter, { binary, brightness });
 */
function lightType(matter, roles) {
  const { devices, behaviors } = matter;
  if (roles.color) {
    // Every ecosystem sends its colours its own way, hue/saturation or CIE xy: both are accepted.
    // Colour temperature is mandatory for an extended colour light, so it is there even when the
    // Gladys light has no such feature.
    return devices.ExtendedColorLightDevice.with(
      behaviors.ColorControlServer.with('HueSaturation', 'Xy', 'ColorTemperature').enable(REMAINING_TIME),
    );
  }
  if (roles.temperature) {
    return devices.ColorTemperatureLightDevice.with(
      behaviors.ColorControlServer.with('ColorTemperature').enable(REMAINING_TIME),
    );
  }
  if (roles.brightness) {
    return devices.DimmableLightDevice;
  }
  return devices.OnOffLightDevice;
}

/**
 * @description Initial colour control state of a light.
 * @param {object} roles - Features of the light, by role.
 * @param {Function} read - Reads the last value of a feature.
 * @returns {object} The colorControl state.
 * @example
 * colorState({ color }, read);
 */
function colorState(roles, read) {
  // Matter apps only offer the whites the light can make. A colour light without colour
  // temperature feature makes its whites with its colour, over the usual range.
  const [lowest, highest] = roles.temperature ? miredsRange(roles.temperature) : [MIREDS_MIN, MIREDS_MAX];
  const temperature = roles.temperature ? read(roles.temperature) : null;
  const color = roles.color ? read(roles.color) : null;
  let colorMode = roles.color ? COLOR_MODE.HUE_SATURATION : COLOR_MODE.COLOR_TEMPERATURE;
  if (roles.color && roles.temperature) {
    colorMode = initialColorMode(color, temperature);
  }
  const state = {
    colorTempPhysicalMinMireds: lowest,
    colorTempPhysicalMaxMireds: highest,
    coupleColorTempToLevelMinMireds: lowest,
    startUpColorTemperatureMireds: null,
    remainingTime: 0,
    colorMode,
    enhancedColorMode: colorMode,
  };
  if (isNumber(temperature)) {
    state.colorTemperatureMireds = toMireds(temperature, roles.temperature);
  }
  if (isNumber(color)) {
    Object.assign(state, colorToHueSaturation(color));
  }
  return state;
}

const light = {
  key: 'light',
  claim(features) {
    return zipRoles({
      binary: lightFeatures(features, LIGHT.BINARY),
      brightness: lightFeatures(features, LIGHT.BRIGHTNESS),
      temperature: lightFeatures(features, LIGHT.TEMPERATURE),
      color: lightFeatures(features, LIGHT.COLOR),
    }).filter((roles) => roles.binary);
  },
  build(matter, roles, ctx) {
    const state = { onOff: { onOff: ctx.read(roles.binary) === 1 } };
    const brightness = roles.brightness ? ctx.read(roles.brightness) : null;
    if (isNumber(brightness)) {
      state.levelControl = { currentLevel: toLevel(brightness, roles.brightness) };
    }
    if (roles.color || roles.temperature) {
      state.colorControl = colorState(roles, ctx.read);
    }
    return { type: lightType(matter, roles), state };
  },
  // A light with a colour and a colour temperature reports both, one derived from the other, and in
  // an order that depends on its integration (zigbee2mqtt: the colour first, at every message): the
  // colour mode is never decided by the last feature pushed. It only changes with a value that
  // changed, to the colour temperature for a white or a temperature, to hue and saturation for any
  // other colour, but a temperature that follows such a colour is the one derived from it.
  toMatter(role, value, roles, state) {
    const current = (state && state.colorControl) || {};
    switch (role) {
      case 'binary':
        return { onOff: { onOff: value === 1 } };
      case 'brightness':
        return { levelControl: { currentLevel: toLevel(value, roles.brightness) } };
      case 'temperature': {
        const colorTemperatureMireds = toMireds(value, roles.temperature);
        const changed = current.colorTemperatureMireds !== colorTemperatureMireds;
        const switchMode = !roles.color || (changed && !colorJustSet(roles));
        return { colorControl: { colorTemperatureMireds, ...(switchMode ? COLOR_TEMPERATURE_MODE : {}) } };
      }
      default: {
        const hueSaturation = colorToHueSaturation(value);
        if (!roles.temperature) {
          return { colorControl: { ...hueSaturation, ...HUE_SATURATION_MODE } };
        }
        const changed =
          current.currentHue !== hueSaturation.currentHue ||
          current.currentSaturation !== hueSaturation.currentSaturation;
        const white = isNearWhite(value);
        if (!white) {
          markColorSet(roles);
        }
        let mode = {};
        if (changed) {
          mode = white ? COLOR_TEMPERATURE_MODE : HUE_SATURATION_MODE;
        }
        return { colorControl: { ...hueSaturation, ...mode } };
      }
    }
  },
  listeners: [
    {
      cluster: 'onOff',
      attribute: 'onOff',
      role: 'binary',
      toGladys: (state) => (state.onOff.onOff ? 1 : 0),
    },
    {
      cluster: 'levelControl',
      attribute: 'currentLevel',
      role: 'brightness',
      debounce: true,
      toGladys: (state, feature) =>
        isNumber(state.levelControl.currentLevel) ? fromLevel(state.levelControl.currentLevel, feature) : null,
    },
    {
      cluster: 'colorControl',
      attribute: 'colorTemperatureMireds',
      role: 'temperature',
      debounce: true,
      toGladys: (state, feature) =>
        state.colorControl.colorMode === COLOR_MODE.COLOR_TEMPERATURE
          ? fromMireds(state.colorControl.colorTemperatureMireds, feature)
          : null,
    },
    // A colour light always offers a colour temperature in Matter (the extended colour light
    // requires it). When the Gladys light has no temperature feature, a white picked that way is
    // sent as the colour of that white, so the light does follow it.
    ...['currentHue', 'currentSaturation', 'currentX', 'currentY', 'colorTemperatureMireds'].map((attribute) => ({
      cluster: 'colorControl',
      attribute,
      role: 'color',
      debounce: true,
      toGladys: (state, feature, roles) => {
        const {
          colorMode,
          currentHue,
          currentSaturation,
          currentX,
          currentY,
          colorTemperatureMireds,
        } = state.colorControl;
        // A colour a Matter app picked: the colour temperature its integration reports with it is
        // derived from it.
        if (colorMode === COLOR_MODE.HUE_SATURATION) {
          markColorSet(roles);
          return hueSaturationToColor(currentHue, currentSaturation);
        }
        if (colorMode === COLOR_MODE.XY) {
          markColorSet(roles);
          return xyToColor(currentX, currentY);
        }
        if (colorMode === COLOR_MODE.COLOR_TEMPERATURE && !roles.temperature) {
          return miredsToColor(colorTemperatureMireds);
        }
        return null;
      },
    })),
  ],
};

module.exports = light;

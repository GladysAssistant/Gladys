const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const light = require('../../../../../services/matter-bridge/lib/adapters/light');
const { COLOR_MODE, COLOR_SYNC_WINDOW_MS } = require('../../../../../services/matter-bridge/lib/constants');
const { createMatter, feature, createContext } = require('../../fakes');

const binary = feature('light-binary', 'light', 'binary', { max: 1 });
const brightness = feature('light-brightness', 'light', 'brightness');
const temperature = feature('light-temperature', 'light', 'temperature');
const color = feature('light-color', 'light', 'color', { max: 16777215 });

const listener = (role, attribute) => light.listeners.find((l) => l.role === role && l.attribute === attribute);

describe('Matter bridge light adapter', () => {
  const matter = createMatter();

  it('should group the features of each light, a light needing an on/off feature', () => {
    const other = feature('other-brightness', 'light', 'brightness');
    expect(light.claim([binary, brightness, temperature, color])).to.deep.equal([
      { binary, brightness, temperature, color },
    ]);
    expect(light.claim([brightness])).to.deep.equal([]);
    expect(light.claim([binary, brightness, other])).to.deep.equal([{ binary, brightness }]);
  });

  it('should not claim the read-only features of a light', () => {
    const readOnlyBinary = feature('ro-binary', 'light', 'binary', { max: 1, read_only: true });
    const readOnlyBrightness = feature('ro-brightness', 'light', 'brightness', { read_only: true });
    expect(light.claim([readOnlyBinary, readOnlyBrightness])).to.deep.equal([]);
    expect(light.claim([readOnlyBinary, binary, brightness])).to.deep.equal([{ binary, brightness }]);
    expect(light.claim([binary, readOnlyBrightness])).to.deep.equal([{ binary }]);
  });

  it('should build an on/off light', () => {
    const { type, state } = light.build(matter, { binary }, createContext({ 'light-binary': 1 }));
    expect(type.name).to.equal('OnOffLightDevice');
    expect(state).to.deep.equal({ onOff: { onOff: true } });
  });

  it('should build a dimmable light', () => {
    const { type, state } = light.build(matter, { binary, brightness }, createContext({ 'light-brightness': 100 }));
    expect(type.name).to.equal('DimmableLightDevice');
    expect(state).to.deep.equal({ onOff: { onOff: false }, levelControl: { currentLevel: 254 } });
  });

  it('should build a dimmable light whose brightness is unknown', () => {
    const { state } = light.build(matter, { binary, brightness }, createContext({}));
    expect(state).to.deep.equal({ onOff: { onOff: false } });
  });

  it('should build a colour temperature light', () => {
    const { type, state } = light.build(matter, { binary, temperature }, createContext({ 'light-temperature': 0 }));
    expect(type.name).to.equal('ColorTemperatureLightDevice');
    const [colorControl] = type.behaviors;
    expect(colorControl.features).to.deep.equal(['ColorTemperature']);
    expect(colorControl.enabled).to.deep.equal({ attributes: { remainingTime: true } });
    expect(state.colorControl).to.include({
      colorMode: COLOR_MODE.COLOR_TEMPERATURE,
      colorTemperatureMireds: 153,
      colorTempPhysicalMinMireds: 153,
      colorTempPhysicalMaxMireds: 500,
      remainingTime: 0,
    });
  });

  it('should offer the whites a colour temperature light in mireds can make', () => {
    const ikea = feature('ikea-temperature', 'light', 'temperature', { min: 250, max: 454 });
    const roles = { binary, temperature: ikea };
    const { state } = light.build(matter, roles, createContext({ 'ikea-temperature': 370 }));
    expect(state.colorControl).to.include({
      colorTemperatureMireds: 370,
      colorTempPhysicalMinMireds: 250,
      colorTempPhysicalMaxMireds: 454,
      coupleColorTempToLevelMinMireds: 250,
    });
    expect(light.toMatter('temperature', 250, roles).colorControl.colorTemperatureMireds).to.equal(250);
  });

  it('should build an extended colour light', () => {
    const { type, state } = light.build(
      matter,
      { binary, temperature, color },
      createContext({ 'light-color': 0xff0000 }),
    );
    expect(type.name).to.equal('ExtendedColorLightDevice');
    expect(type.behaviors[0].features).to.deep.equal(['HueSaturation', 'Xy', 'ColorTemperature']);
    expect(state.colorControl).to.include({
      colorMode: COLOR_MODE.HUE_SATURATION,
      currentHue: 0,
      currentSaturation: 254,
    });
    expect(state.colorControl).to.not.have.property('colorTemperatureMireds');
  });

  it('should build an extended colour light whose colour is unknown', () => {
    const { state } = light.build(matter, { binary, color }, createContext({}));
    expect(state.colorControl).to.not.have.property('currentHue');
    // Its whites are made with its colour, over the usual range.
    expect(state.colorControl).to.include({ colorTempPhysicalMinMireds: 153, colorTempPhysicalMaxMireds: 500 });
  });

  it('should convert Gladys states to Matter', () => {
    const roles = { binary, brightness, temperature, color };
    expect(light.toMatter('binary', 1, roles)).to.deep.equal({ onOff: { onOff: true } });
    expect(light.toMatter('brightness', 0, roles)).to.deep.equal({ levelControl: { currentLevel: 1 } });
    expect(light.toMatter('temperature', 100, roles)).to.deep.equal({
      colorControl: {
        colorTemperatureMireds: 500,
        colorMode: COLOR_MODE.COLOR_TEMPERATURE,
        enhancedColorMode: COLOR_MODE.COLOR_TEMPERATURE,
      },
    });
    expect(light.toMatter('color', 0x00ff00, roles)).to.deep.equal({
      colorControl: {
        currentHue: 85,
        currentSaturation: 254,
        colorMode: COLOR_MODE.HUE_SATURATION,
        enhancedColorMode: COLOR_MODE.HUE_SATURATION,
      },
    });
  });

  it('should convert Matter changes to Gladys values', () => {
    expect(listener('binary', 'onOff').toGladys({ onOff: { onOff: true } })).to.equal(1);
    expect(listener('binary', 'onOff').toGladys({ onOff: { onOff: false } })).to.equal(0);
    const level = listener('brightness', 'currentLevel');
    expect(level.debounce).to.equal(true);
    expect(level.toGladys({ levelControl: { currentLevel: 254 } }, brightness)).to.equal(100);
    expect(level.toGladys({ levelControl: { currentLevel: null } }, brightness)).to.equal(null);
    const mireds = listener('temperature', 'colorTemperatureMireds');
    expect(
      mireds.toGladys(
        { colorControl: { colorMode: COLOR_MODE.COLOR_TEMPERATURE, colorTemperatureMireds: 500 } },
        temperature,
      ),
    ).to.equal(100);
    expect(mireds.toGladys({ colorControl: { colorMode: COLOR_MODE.XY } }, temperature)).to.equal(null);
    const hue = listener('color', 'currentHue');
    const colorOnly = { binary, color };
    expect(
      hue.toGladys(
        { colorControl: { colorMode: COLOR_MODE.HUE_SATURATION, currentHue: 0, currentSaturation: 254 } },
        color,
        colorOnly,
      ),
    ).to.equal(0xff0000);
    expect(
      hue.toGladys({ colorControl: { colorMode: COLOR_MODE.XY, currentX: 45940, currentY: 19595 } }, color, colorOnly),
    ).to.equal(0xff0000);
    const roles = { binary, color, temperature };
    expect(hue.toGladys({ colorControl: { colorMode: COLOR_MODE.COLOR_TEMPERATURE } }, color, roles)).to.equal(null);
  });

  it('should send the white picked on a colour light without temperature as its colour', () => {
    const white = listener('color', 'colorTemperatureMireds');
    expect(white.debounce).to.equal(true);
    const warm = { colorControl: { colorMode: COLOR_MODE.COLOR_TEMPERATURE, colorTemperatureMireds: 370 } };
    expect(white.toGladys(warm, color, { binary, color })).to.equal(0xffa758);
    // A light with a temperature feature of its own receives the white there instead.
    expect(white.toGladys(warm, color, { binary, color, temperature })).to.equal(null);
    const unknown = { colorControl: { colorMode: COLOR_MODE.COLOR_TEMPERATURE, colorTemperatureMireds: null } };
    expect(white.toGladys(unknown, color, { binary, color })).to.equal(null);
  });

  describe('colour mode of a light with a colour and a colour temperature', () => {
    // A zigbee2mqtt bulb, whose temperature is in mireds. With color_sync (on by default),
    // zigbee2mqtt reports the white of the temperature as the colour of a bulb in white mode, and the
    // temperature closest to the colour of a bulb in colour mode; its states come in key order, the
    // colour first, and every message carries both.
    const z2mTemperature = feature('bulb-temperature', 'light', 'temperature', { min: 150, max: 500 });
    const RED = 0xff0000;
    const WHITE_250 = 0xffecbd;
    const WHITE_370 = 0xffce77;
    let clock;
    let roles;
    let state;

    const build = (values) => {
      roles = { binary, temperature: z2mTemperature, color };
      state = light.build(matter, roles, createContext(values)).state;
    };
    const push = (role, value) => {
      const patch = light.toMatter(role, value, roles, state);
      state.colorControl = { ...state.colorControl, ...patch.colorControl };
      return patch;
    };
    const mode = () => state.colorControl.colorMode;

    beforeEach(() => {
      clock = sinon.useFakeTimers();
    });

    afterEach(() => {
      clock.restore();
    });

    it('should build the light in the mode its colour tells', () => {
      build({ 'light-color': WHITE_370, 'bulb-temperature': 370 });
      expect(state.colorControl).to.include({ colorMode: COLOR_MODE.COLOR_TEMPERATURE, enhancedColorMode: 2 });
      build({ 'light-color': RED, 'bulb-temperature': 153 });
      expect(mode()).to.equal(COLOR_MODE.HUE_SATURATION);
      build({ 'bulb-temperature': 370 });
      expect(mode()).to.equal(COLOR_MODE.COLOR_TEMPERATURE);
      build({});
      expect(mode()).to.equal(COLOR_MODE.HUE_SATURATION);
    });

    it('should switch to hue and saturation on a colour, whatever the temperature derived from it', () => {
      build({ 'light-color': WHITE_370, 'bulb-temperature': 370 });
      push('color', RED);
      push('temperature', 153);
      expect(mode()).to.equal(COLOR_MODE.HUE_SATURATION);
      expect(state.colorControl.colorTemperatureMireds).to.equal(153);
    });

    it('should switch to the colour temperature on a white, given as a colour and a temperature', () => {
      build({ 'light-color': RED, 'bulb-temperature': 153 });
      push('color', WHITE_250);
      push('temperature', 250);
      expect(mode()).to.equal(COLOR_MODE.COLOR_TEMPERATURE);
    });

    it('should decide the same when the temperature comes first', () => {
      build({ 'light-color': WHITE_370, 'bulb-temperature': 370 });
      push('temperature', 153);
      push('color', RED);
      expect(mode()).to.equal(COLOR_MODE.HUE_SATURATION);
      clock.tick(COLOR_SYNC_WINDOW_MS);
      push('temperature', 250);
      push('color', WHITE_250);
      expect(mode()).to.equal(COLOR_MODE.COLOR_TEMPERATURE);
    });

    it('should keep the mode on a message that changes neither value', () => {
      build({ 'light-color': RED, 'bulb-temperature': 153 });
      expect(push('color', RED).colorControl).to.not.have.property('colorMode');
      expect(push('temperature', 153).colorControl).to.not.have.property('colorMode');
      build({ 'light-color': WHITE_370, 'bulb-temperature': 370 });
      expect(push('color', WHITE_370).colorControl).to.not.have.property('colorMode');
      expect(mode()).to.equal(COLOR_MODE.COLOR_TEMPERATURE);
    });

    it('should switch to the colour temperature on a temperature that comes on its own', () => {
      build({ 'light-color': WHITE_370, 'bulb-temperature': 370 });
      push('color', RED);
      clock.tick(COLOR_SYNC_WINDOW_MS);
      push('temperature', 300);
      expect(mode()).to.equal(COLOR_MODE.COLOR_TEMPERATURE);
    });

    it('should keep the colour a Matter app picked when the temperature derived from it comes back', () => {
      build({ 'light-color': WHITE_370, 'bulb-temperature': 370 });
      // matter.js sets the mode of the colour picked, and the bridge sends it to Gladys.
      state.colorControl = { ...state.colorControl, colorMode: COLOR_MODE.HUE_SATURATION, currentHue: 170 };
      listener('color', 'currentHue').toGladys(state, color, roles);
      push('temperature', 160);
      expect(mode()).to.equal(COLOR_MODE.HUE_SATURATION);
      clock.tick(COLOR_SYNC_WINDOW_MS);
      state.colorControl = { ...state.colorControl, colorMode: COLOR_MODE.XY, currentX: 45940, currentY: 19595 };
      listener('color', 'currentX').toGladys(state, color, roles);
      push('temperature', 155);
      expect(mode()).to.equal(COLOR_MODE.XY);
    });

    it('should keep the mode of a light with a single colour feature', () => {
      const colorLight = { binary, color };
      expect(light.toMatter('color', 0xffffff, colorLight, {}).colorControl).to.include({
        colorMode: COLOR_MODE.HUE_SATURATION,
      });
      const whiteLight = { binary, temperature: z2mTemperature };
      const whiteState = { colorControl: { colorTemperatureMireds: 370 } };
      expect(light.toMatter('temperature', 370, whiteLight, whiteState).colorControl).to.include({
        colorMode: COLOR_MODE.COLOR_TEMPERATURE,
      });
    });
  });
});

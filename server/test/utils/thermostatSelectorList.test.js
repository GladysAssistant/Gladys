const { expect } = require('chai');

const {
  parseSelectorList,
  serializeSelectorList,
  parseOtherDevices,
  serializeOtherDevices,
  parseDevicesOff,
  mergeSameTarget,
} = require('../../utils/thermostatSelectorList');

describe('thermostatSelectorList: the other devices', () => {
  const other = { target: 'setpoint-2', mode: null, power: 'power-2', state: null };

  it('should read them, without the main one, a duplicate or an entry with no setpoint', () => {
    const value = JSON.stringify([
      { target: 'setpoint-1' },
      { target: ' setpoint-2 ', power: 'power-2', mode: '', state: 3 },
      { target: 'setpoint-2' },
      { power: 'power-3' },
      null,
    ]);
    expect(parseOtherDevices(value, 'setpoint-1')).to.deep.equal([other]);
  });

  it('should read a value that is no list as no device', () => {
    [null, '', 'nope', '{"target":"setpoint-2"}'].forEach((value) => {
      expect(parseOtherDevices(value)).to.deep.equal([]);
    });
  });

  it('should write them back without their empty keys', () => {
    expect(serializeOtherDevices([other])).to.equal('[{"target":"setpoint-2","power":"power-2"}]');
    expect(serializeOtherDevices([])).to.equal('');
  });

  it('should read the devices switched off', () => {
    expect([...parseDevicesOff('{"wire-1":12,"wire-2":null}')]).to.deep.equal([
      ['wire-1', 12],
      ['wire-2', null],
    ]);
    [undefined, '', 'nope', 'null'].forEach((value) => expect(parseDevicesOff(value).size).to.equal(0));
  });
});

describe('thermostatSelectorList: parseSelectorList', () => {
  it('should read an empty param as no sensor', () => {
    expect(parseSelectorList(null)).to.deep.equal([]);
    expect(parseSelectorList(undefined)).to.deep.equal([]);
    expect(parseSelectorList('')).to.deep.equal([]);
  });

  it('should read a single selector, the format saved before several were allowed', () => {
    expect(parseSelectorList('salon-window')).to.deep.equal(['salon-window']);
  });

  it('should read a JSON array of selectors', () => {
    expect(parseSelectorList('["salon-window","kitchen-door"]')).to.deep.equal(['salon-window', 'kitchen-door']);
  });

  it('should accept an array as it is', () => {
    expect(parseSelectorList(['salon-window', 'kitchen-door'])).to.deep.equal(['salon-window', 'kitchen-door']);
  });

  it('should drop empty, duplicate and non-string entries', () => {
    expect(parseSelectorList('["a", "", " a ", 3, null, "b"]')).to.deep.equal(['a', 'b']);
  });

  it('should read a malformed array as a single selector rather than throw', () => {
    expect(parseSelectorList('[not json')).to.deep.equal(['[not json']);
  });

  it('should ignore a value that is not text', () => {
    expect(parseSelectorList(42)).to.deep.equal([]);
  });
});

describe('thermostatSelectorList: serializeSelectorList', () => {
  it('should store no sensor as an empty value', () => {
    expect(serializeSelectorList([])).to.equal('');
    expect(serializeSelectorList(null)).to.equal('');
  });

  it('should keep a single sensor as a plain selector', () => {
    expect(serializeSelectorList(['salon-window'])).to.equal('salon-window');
  });

  it('should store several sensors as a JSON array', () => {
    expect(serializeSelectorList(['salon-window', 'kitchen-door', 'salon-window'])).to.equal(
      '["salon-window","kitchen-door"]',
    );
  });
});

describe('mergeSameTarget', () => {
  it('should keep the controls of the device already there, whichever comes first', () => {
    const own = { target: 'new', mode: null, power: 'own-power', state: null, migrated: false };
    const moved = { target: 'new', mode: 'moved-mode', power: 'moved-power', state: 'moved-state', migrated: true };
    const other = { target: 'other', mode: null, power: null, state: null, migrated: false };
    const merged = { target: 'new', mode: 'moved-mode', power: 'own-power', state: 'moved-state', migrated: false };
    expect(mergeSameTarget([own, other, moved])).to.deep.equal([merged, other]);
    expect(mergeSameTarget([moved, other, own])).to.deep.equal([merged, other]);
    const bare = { target: 'new', mode: null, power: null, state: null, migrated: false };
    expect(mergeSameTarget([bare, moved])).to.deep.equal([{ ...moved, migrated: false }]);
  });
});

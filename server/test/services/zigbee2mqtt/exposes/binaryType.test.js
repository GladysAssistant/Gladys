const { assert } = require('chai');

const binaryType = require('../../../../services/zigbee2mqtt/exposes/binaryType');

describe('zigbee2mqtt binaryType', () => {
  const expose = {
    name: 'state',
    value_on: 'ON',
    value_off: 7,
  };
  // A real Zigbee2mqtt contact expose: "Indicates if the contact is closed (= true) or
  // open (= false)". Gladys opening sensors agree (1 = closed), so no value reversal.
  const contactExpose = {
    name: 'contact',
    value_on: true,
    value_off: false,
  };

  it('should write 1 value', () => {
    const result = binaryType.writeValue(expose, 1);
    assert.equal(result, 'ON');
  });

  it('should write 0 value', () => {
    const result = binaryType.writeValue(expose, 0);
    assert.equal(result, 7);
  });

  it('should read 1 value', () => {
    const result = binaryType.readValue(expose, 'ON');
    assert.equal(result, 1);
  });

  it('should read 0 value', () => {
    const result = binaryType.readValue(expose, 7);
    assert.equal(result, 0);
  });

  it('should write Gladys CLOSED (1) as contact true', () => {
    const result = binaryType.writeValue(contactExpose, 1);
    assert.equal(result, true);
  });

  it('should write Gladys OPEN (0) as contact false', () => {
    const result = binaryType.writeValue(contactExpose, 0);
    assert.equal(result, false);
  });

  it('should read contact true as Gladys CLOSED (1)', () => {
    const result = binaryType.readValue(contactExpose, true);
    assert.equal(result, 1);
  });

  it('should read contact false as Gladys OPEN (0)', () => {
    const result = binaryType.readValue(contactExpose, false);
    assert.equal(result, 0);
  });

  it('should read unknown value', () => {
    const result = binaryType.readValue(expose, 'unknown');
    assert.equal(result, undefined);
  });
});

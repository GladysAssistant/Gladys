const { assert } = require('chai');

const binaryType = require('../../../../services/zigbee2mqtt/exposes/binaryType');
const { OPENING_SENSOR_STATE } = require('../../../../utils/constants');

// A real Zigbee2mqtt contact expose, like the one an Aqara door/window sensor publishes:
// "Indicates if the contact is closed (= true) or open (= false)".
// https://www.zigbee2mqtt.io/devices/MCCGQ11LM.html
const contactExpose = {
  name: 'contact',
  type: 'binary',
  value_on: true,
  value_off: false,
};

describe('zigbee2mqtt binaryType contact expose', () => {
  it('should read contact true as Gladys CLOSED (1)', () => {
    // Zigbee2mqtt publishes contact = true when the door/window is CLOSED, and Gladys
    // opening sensors store OPENING_SENSOR_STATE.CLOSE (1) for a closed opening.
    const result = binaryType.readValue(contactExpose, true);
    assert.equal(result, OPENING_SENSOR_STATE.CLOSE);
  });

  it('should read contact false as Gladys OPEN (0)', () => {
    const result = binaryType.readValue(contactExpose, false);
    assert.equal(result, OPENING_SENSOR_STATE.OPEN);
  });

  it('should write Gladys CLOSED (1) as contact true', () => {
    const result = binaryType.writeValue(contactExpose, OPENING_SENSOR_STATE.CLOSE);
    assert.equal(result, true);
  });

  it('should write Gladys OPEN (0) as contact false', () => {
    const result = binaryType.writeValue(contactExpose, OPENING_SENSOR_STATE.OPEN);
    assert.equal(result, false);
  });
});

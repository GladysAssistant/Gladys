const { assert } = require('chai');

const binaryType = require('../../../../services/zigbee2mqtt/exposes/binaryType');
const { buildFeatures } = require('../../../../services/zigbee2mqtt/utils/features/buildFeatures');

describe('zigbee2mqtt water leak binaryType', () => {
  const waterExpose = {
    name: 'water',
    property: 'water',
    type: 'binary',
    access: 1,
    value_on: true,
    value_off: false,
  };

  it('should read the water alarm back', () => {
    assert.equal(binaryType.readValue(waterExpose, true), 1);
    assert.equal(binaryType.readValue(waterExpose, false), 0);
  });

  it('should build a leak sensor feature, not a switch', () => {
    const [feature] = buildFeatures('water-detector', waterExpose);

    assert.deepEqual(feature, {
      read_only: true,
      has_feedback: false,
      min: 0,
      max: 1,
      category: 'leak-sensor',
      type: 'binary',
      name: 'Water',
      external_id: 'zigbee2mqtt:water-detector:leak-sensor:binary:water',
      selector: 'zigbee2mqtt-water-detector-leak-sensor-binary-water',
      unit: null,
    });
  });
});

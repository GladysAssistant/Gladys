const { expect } = require('chai');
const { getBatteryPercent } = require('../../../../services/xiaomi/lib/utils/getBatteryPercent');

describe('xiaomi.getBatteryPercent', () => {
  it('should increase with voltage between minVolt and maxVolt', () => {
    // Xiaomi MIN_VOLT/MAX_VOLT are 2800/3300 mV; a battery near empty must
    // report close to 0% and a battery near full close to 100%.
    expect(getBatteryPercent(2801, 2800, 3300)).equals(0);
    expect(getBatteryPercent(2900, 2800, 3300)).equals(20);
    expect(getBatteryPercent(3050, 2800, 3300)).equals(50);
    expect(getBatteryPercent(3200, 2800, 3300)).equals(80);
    expect(getBatteryPercent(3299, 2800, 3300)).equals(100);
  });

  it('should clamp below minVolt and above maxVolt', () => {
    expect(getBatteryPercent(2700, 2800, 3300)).equals(0);
    expect(getBatteryPercent(3400, 2800, 3300)).equals(100);
  });
});

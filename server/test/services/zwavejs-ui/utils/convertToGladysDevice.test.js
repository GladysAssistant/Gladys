const { expect } = require('chai');
const { convertToGladysDevice } = require('../../../../services/zwavejs-ui/utils/convertToGladysDevice');
const { COMMANDCLASS, EXPOSES } = require('../../../../services/zwavejs-ui/lib/constants');
const { DEVICE_FEATURE_CATEGORIES } = require('../../../../utils/constants');

describe('zwaveJSUIHandler.convertToGladysDevice', () => {
  it('should not leak a refined category between devices through the shared EXPOSES feature', () => {
    const serviceId = 'de1e954e-bfae-4ee2-9cac-1d4ae3ac8eea';
    const binarySensorValue = (sensorType) => ({
      id: 1,
      nodeId: 1,
      commandClass: COMMANDCLASS.BINARY_SENSOR,
      commandClassName: 'Binary Sensor',
      propertyName: 'any',
      propertyKeyName: '',
      endpoint: 0,
      commandClassVersion: 1,
      ccSpecific: { sensorType },
    });

    const smokeDevice = convertToGladysDevice(serviceId, {
      id: 7,
      values: { '7-48-0-any': binarySensorValue(0x02) },
    });
    const motionDevice = convertToGladysDevice(serviceId, {
      id: 8,
      values: { '8-48-0-any': binarySensorValue(0x0b) },
    });

    expect(smokeDevice.features[0].category).equals(DEVICE_FEATURE_CATEGORIES.SMOKE_SENSOR);
    expect(motionDevice.features[0].category).equals(DEVICE_FEATURE_CATEGORIES.MOTION_SENSOR);
    // The EXPOSES feature is a module-level singleton: it must keep its
    // original category for the next devices being converted.
    expect(EXPOSES.binary_sensor.any.category).equals(DEVICE_FEATURE_CATEGORIES.MOTION_SENSOR);
  });
});

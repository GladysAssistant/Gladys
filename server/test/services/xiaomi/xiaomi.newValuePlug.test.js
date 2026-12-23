const { expect } = require('chai');

const { newValuePlug } = require('../../../services/xiaomi/lib/event/xiaomi.newValuePlug');
const { DEVICE_FEATURE_UNITS } = require('../../../utils/constants');

describe('Xiaomi newValuePlug', () => {
  let context;
  let addedDevice;
  let emittedStates;

  beforeEach(() => {
    addedDevice = null;
    emittedStates = [];
    context = {
      serviceId: 'a810b8db-6d04-4697-bed3-c4b72c996279',
      addDevice: (sid, sensor) => {
        addedDevice = sensor;
      },
      gladys: {
        event: {
          emit: (eventName, payload) => {
            emittedStates.push(payload);
          },
        },
      },
    };
  });

  it('should define the power feature in watts, the unit the gateway reports load_power in', () => {
    newValuePlug.call(context, { sid: '55873244', model: 'plug' }, { load_power: 4.9, power_consumed: 1.2 });

    expect(addedDevice).to.not.equal(null);
    const powerFeature = addedDevice.features.find((f) => f.external_id === 'xiaomi:55873244:plug:power');
    expect(powerFeature.unit).to.equal(DEVICE_FEATURE_UNITS.WATT);
  });

  it('should store the raw load_power value as the state, so the feature unit must be watts', () => {
    newValuePlug.call(context, { sid: '55873244', model: 'plug' }, { load_power: 4.9 });

    const powerState = emittedStates.find((s) => s.device_feature_external_id === 'xiaomi:55873244:plug:power');
    expect(powerState.state).to.equal(4.9);
  });
});

const { expect } = require('chai');

const { setValue } = require('../../../services/xiaomi/lib/commands/xiaomi.setValue');

const SID = '55873244';
const IP = '192.168.1.10';

describe('Xiaomi setValue', () => {
  let sentMessages;
  let context;

  beforeEach(() => {
    sentMessages = [];
    context = {
      serviceId: 'a810b8db-6d04-4697-bed3-c4b72c996279',
      sensors: {
        [SID]: {
          params: [
            {
              name: 'GATEWAY_PASSWORD',
              value: 'aaaaaaaaaaaaaaaa',
            },
          ],
        },
      },
      gatewayIpBySensorSid: new Map([[SID, IP]]),
      sensorModelBySensorSid: new Map([[SID, 'ctrl_neutral2']]),
      gatewayTokenByIp: new Map([[IP, 'gatewaytoken']]),
      socket: {
        send: (msgStr) => {
          sentMessages.push(JSON.parse(msgStr));
        },
      },
    };
  });

  it('should send the requested state on channel 0', () => {
    const device = {
      external_id: `xiaomi:${SID}`,
      model: 'xiaomi-duplex-wired-switch',
    };
    const deviceFeature = {
      external_id: `xiaomi:${SID}:duplex-wired-switch:channel-0:binary`,
    };
    setValue.call(context, device, deviceFeature, 1);

    expect(sentMessages.length).to.equal(1);
    const data = JSON.parse(sentMessages[0].data);
    expect(data.channel_0).to.equal('on');
    expect(data.channel_1).to.equal(undefined);
  });

  it('should send off on channel 0 when asked', () => {
    const device = {
      external_id: `xiaomi:${SID}`,
      model: 'xiaomi-duplex-wired-switch',
    };
    const deviceFeature = {
      external_id: `xiaomi:${SID}:duplex-wired-switch:channel-0:binary`,
    };
    setValue.call(context, device, deviceFeature, 0);

    expect(sentMessages.length).to.equal(1);
    const data = JSON.parse(sentMessages[0].data);
    expect(data.channel_0).to.equal('off');
  });

  it('should send the requested state on channel 1, not on channel 0', () => {
    const device = {
      external_id: `xiaomi:${SID}`,
      model: 'xiaomi-duplex-wired-switch',
    };
    const deviceFeature = {
      external_id: `xiaomi:${SID}:duplex-wired-switch:channel-1:binary`,
    };
    setValue.call(context, device, deviceFeature, 1);

    expect(sentMessages.length).to.equal(1);
    const data = JSON.parse(sentMessages[0].data);
    expect(data.channel_1).to.equal('on');
    expect(data.channel_0).to.equal(undefined);
  });
});

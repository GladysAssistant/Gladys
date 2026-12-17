const { expect } = require('chai');

const {
  getGraceDeadline,
  isDevicePathUnder,
  getMatterAvailability,
  parseMatterExternalId,
  parseMatterFeatureExternalId,
} = require('../../../../services/matter/utils/getMatterAvailability');

describe('Matter.getMatterAvailability', () => {
  it('should give a grace delay to a connected node which starts reconnecting only', () => {
    const now = new Date('2026-11-24T10:00:00.000Z');
    const connected = { status: 'connected', available: true, graceDeadline: null };
    expect(getGraceDeadline('reconnecting', connected, now)).to.deep.equal(new Date('2026-11-24T10:00:30.000Z'));
    // matter.js creates every node reconnecting
    expect(getGraceDeadline('reconnecting', undefined, now)).to.equal(null);
    expect(getGraceDeadline('reconnecting', { status: 'disconnected', available: false }, now)).to.equal(null);
    expect(getGraceDeadline('disconnected', connected, now)).to.equal(null);
    expect(getGraceDeadline('waiting-for-discovery', connected, now)).to.equal(null);
    expect(getGraceDeadline('connected', connected, now)).to.equal(null);
  });
  it('should keep the grace delay running while matter.js waits for the address of the node', () => {
    const now = new Date('2026-11-24T10:00:10.000Z');
    const graceDeadline = new Date('2026-11-24T10:00:30.000Z');
    const reconnecting = { status: 'reconnecting', available: true, graceDeadline };
    expect(getGraceDeadline('waiting-for-discovery', reconnecting, now)).to.equal(graceDeadline);
    expect(getGraceDeadline('waiting-for-discovery', { ...reconnecting, available: false }, now)).to.equal(null);
    expect(getGraceDeadline('disconnected', reconnecting, now)).to.equal(null);
  });
  it('should tell the devices of a bridged device', () => {
    expect(isDevicePathUnder('1:child_endpoint:3', '1:child_endpoint:3')).to.equal(true);
    expect(isDevicePathUnder('1:child_endpoint:3:child_endpoint:5', '1:child_endpoint:3')).to.equal(true);
    expect(isDevicePathUnder('1:child_endpoint:31', '1:child_endpoint:3')).to.equal(false);
  });
  it('should give the availability of a device', () => {
    expect(getMatterAvailability(true, [], '1')).to.deep.equal({ available: true, reason: null });
    expect(getMatterAvailability(false, [], '1')).to.deep.equal({ available: false, reason: 'node-offline' });
    expect(getMatterAvailability(true, ['1:child_endpoint:3'], '1:child_endpoint:3')).to.deep.equal({
      available: false,
      reason: 'bridged-unreachable',
    });
    expect(getMatterAvailability(true, ['1:child_endpoint:3'], '1:child_endpoint:4')).to.deep.equal({
      available: true,
      reason: null,
    });
  });
  it('should split an external_id', () => {
    expect(parseMatterExternalId('matter:12:1:child_endpoint:3')).to.deep.equal({
      nodeId: '12',
      devicePath: '1:child_endpoint:3',
    });
  });
  it('should give the endpoint of a feature, whatever its device', () => {
    expect(parseMatterFeatureExternalId('matter:12:2:1029')).to.deep.equal({ nodeId: '12', devicePath: '2' });
    expect(parseMatterFeatureExternalId('matter:12:1:258:position')).to.deep.equal({ nodeId: '12', devicePath: '1' });
    expect(parseMatterFeatureExternalId('matter:12:1:child_endpoint:3:child_endpoint:5:6')).to.deep.equal({
      nodeId: '12',
      devicePath: '1:child_endpoint:3:child_endpoint:5',
    });
    // the external_id of a device gives its own path
    expect(parseMatterFeatureExternalId('matter:12:1:child_endpoint:3')).to.deep.equal({
      nodeId: '12',
      devicePath: '1:child_endpoint:3',
    });
  });
});

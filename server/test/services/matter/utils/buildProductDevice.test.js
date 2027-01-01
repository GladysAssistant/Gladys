const { expect } = require('chai');

const { buildProductDevice } = require('../../../../services/matter/utils/buildProductDevice');

const endpointDevice = (devicePath, featureSuffixes, role = null) => ({
  devicePath,
  role,
  gladysDevice: {
    name: `Vendor (Product) ${devicePath}`,
    external_id: `matter:1234:${devicePath}`,
    selector: `matter-1234-${devicePath.replace(/:/g, '-')}`,
    service_id: 'service-1',
    should_poll: false,
    params: [{ name: 'UNIQUE_ID', value: 'ABC' }],
    features: featureSuffixes.map((suffix) => ({
      external_id: `matter:1234:${devicePath}:${suffix}`,
      selector: `matter-1234-${devicePath}-${suffix}`,
    })),
  },
});

describe('Matter.buildProductDevice', () => {
  it('should make one device of the endpoints of the node, under the path of the first one', () => {
    const device = buildProductDevice(1234n, {
      path: null,
      naming: { product: 'T/H sensor', group: '' },
      endpoints: [endpointDevice('1', ['1026'], 'temperature'), endpointDevice('2', ['1029'], 'humidity')],
    });
    expect(device).to.deep.equal({
      name: 'Vendor (Product) 1',
      external_id: 'matter:1234:1',
      selector: 'matter-1234-1',
      service_id: 'service-1',
      should_poll: false,
      params: [{ name: 'UNIQUE_ID', value: 'ABC' }],
      features: [
        { external_id: 'matter:1234:1:1026', selector: 'matter-1234-1-1026' },
        { external_id: 'matter:1234:2:1029', selector: 'matter-1234-2-1029' },
      ],
      matter_naming: { product: 'T/H sensor', role: 'temperature', group: '' },
    });
  });

  it('should give a bridged device the path of the bridged device', () => {
    const device = buildProductDevice('1234', {
      path: '1:child_endpoint:3',
      naming: { product: 'Desk power strip', group: '1:child_endpoint:3' },
      // the endpoint of the bridged device has no feature: the first role is the one of an outlet
      endpoints: [
        endpointDevice('1:child_endpoint:3:child_endpoint:4', ['6']),
        endpointDevice('1:child_endpoint:3:child_endpoint:5', ['6'], 'outlet'),
      ],
    });
    expect(device.external_id).to.equal('matter:1234:1:child_endpoint:3');
    expect(device.selector).to.equal('matter-1234-1-child-endpoint-3');
    expect(device.features).to.have.lengthOf(2);
    expect(device.matter_naming).to.deep.equal({
      product: 'Desk power strip',
      role: 'outlet',
      group: '1:child_endpoint:3',
    });
  });

  it('should give no role when no endpoint has one', () => {
    const device = buildProductDevice(1234n, {
      path: null,
      naming: { product: null, group: '' },
      endpoints: [endpointDevice('1', ['6'])],
    });
    expect(device.matter_naming).to.deep.equal({ product: null, role: null, group: '' });
  });
});

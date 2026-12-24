// Matter devices page: a paired device already in Gladys is only proposed as "to update" when what
// the integration provides has changed, and updating it keeps what the integration doesn't manage.
describe('Matter devices', () => {
  const serverUrl = Cypress.env('serverUrl');
  const EXTERNAL_ID = 'matter:1234:2';
  const feature = (name, type, suffix, unit) => ({
    name,
    category: 'energy-sensor',
    type,
    external_id: `${EXTERNAL_ID}:${suffix}`,
    selector: `cypress-matter-plug-${suffix}`,
    unit,
    read_only: true,
    keep_history: true,
    has_feedback: false,
    min: 0,
    max: 1000000
  });
  const indexFeature = { ...feature('Energy', 'index', 'index', 'kilowatt-hour'), id: 'feature-index-id' };
  const powerFeature = feature('Power', 'power', 'power', 'watt');
  // The device as the user has it in Gladys: renamed, in a room, with a param written by the core
  const gladysDevice = {
    id: 'device-id',
    name: 'Washing machine plug',
    selector: 'washing-machine-plug',
    external_id: EXTERNAL_ID,
    room_id: 'room-id',
    features: [indexFeature],
    params: [
      { id: 'param-1', name: 'UNIQUE_ID', value: 'unique-id' },
      { id: 'param-2', name: 'SERIAL_NUMBER', value: 'serial-number' },
      { id: 'param-3', name: 'ENERGY_INDEX_LAST_PROCESSED_feature-index-id', value: '2026-11-15T13:00:00.000Z' }
    ]
  };
  // The same device as Matter publishes it: generic name, and only the params of the integration
  const pairedDevice = {
    name: 'IKEA of Sweden (GRILLPLATS Plug) 2',
    external_id: EXTERNAL_ID,
    features: [indexFeature],
    params: [
      { name: 'UNIQUE_ID', value: 'unique-id' },
      { name: 'SERIAL_NUMBER', value: 'serial-number' }
    ]
  };

  const visitWithPairedDevice = (device, { gladys = gladysDevice, gladysDevices = [gladys], nodes = [] } = {}) => {
    cy.intercept(
      { method: 'GET', url: `${serverUrl}/api/v1/service/matter/variable/MATTER_ENABLED` },
      { body: { value: 'true' } }
    );
    // like the server, the search only matches the name of the Gladys device (and its external_id)
    cy.intercept({ method: 'GET', url: `${serverUrl}/api/v1/service/matter/device*` }, req => {
      const { search } = req.query;
      req.reply({
        body: gladysDevices.filter(
          gladysDev => !search || gladysDev.name.toLowerCase().includes(String(search).toLowerCase())
        )
      });
    });
    cy.intercept({ method: 'GET', url: `${serverUrl}/api/v1/service/matter/node` }, { body: nodes });
    cy.intercept({ method: 'GET', url: `${serverUrl}/api/v1/service/matter/paired-device` }, { body: [device] }).as(
      'getPairedDevices'
    );
    cy.visit('/dashboard/integration/device/matter');
    cy.wait('@getPairedDevices');
  };

  // the session is not kept between tests: every test visits the page again
  beforeEach(() => {
    cy.login();
  });

  it('should not propose to update a device that only differs by params added by the core', () => {
    visitWithPairedDevice(pairedDevice);

    cy.contains('Washing machine plug').should('exist');
    cy.get('[data-cy=matter-paired-device]').should('not.exist');
  });

  it('should propose to update a device when a param of the integration has changed', () => {
    visitWithPairedDevice({
      ...pairedDevice,
      params: [
        { name: 'UNIQUE_ID', value: 'unique-id' },
        { name: 'SERIAL_NUMBER', value: 'new-serial-number' }
      ]
    });

    cy.get('[data-cy=matter-paired-device]').should('have.length', 1);
  });

  it('should name the existing device on the update card and keep its name and params when updating', () => {
    visitWithPairedDevice({ ...pairedDevice, features: [indexFeature, powerFeature] });
    cy.intercept({ method: 'POST', url: `${serverUrl}/api/v1/device` }, req => {
      req.reply(req.body);
    }).as('saveDevice');

    cy.get('[data-cy=matter-paired-device]')
      .should('have.length', 1)
      .find('.card-header')
      .should('contain', 'Washing machine plug')
      .and('not.contain', 'GRILLPLATS');
    cy.get('[data-cy=matter-paired-device-save]')
      .i18n('integration.matter.device.updateInGladys')
      .click();

    cy.wait('@saveDevice').then(({ request }) => {
      const { body } = request;
      expect(body).to.have.property('id', 'device-id');
      expect(body).to.have.property('selector', 'washing-machine-plug');
      expect(body).to.have.property('name', 'Washing machine plug');
      expect(body).to.have.property('room_id', 'room-id');
      expect(body).to.have.property('external_id', EXTERNAL_ID);
      // the features are the ones published by Matter
      expect(body.features.map(f => f.external_id)).to.deep.equal([indexFeature.external_id, powerFeature.external_id]);
      // the params of the integration are refreshed, the one written by the core is kept
      expect(body.params).to.deep.equal([
        { name: 'UNIQUE_ID', value: 'unique-id' },
        { name: 'SERIAL_NUMBER', value: 'serial-number' },
        { id: 'param-3', name: 'ENERGY_INDEX_LAST_PROCESSED_feature-index-id', value: '2026-11-15T13:00:00.000Z' }
      ]);
    });
  });

  it('should keep updating the existing device when the search only matches the Matter name', () => {
    visitWithPairedDevice({ ...pairedDevice, features: [indexFeature, powerFeature] });
    cy.intercept({ method: 'POST', url: `${serverUrl}/api/v1/device` }, req => {
      req.reply(req.body);
    }).as('saveDevice');

    // the search hides the Gladys device from the list, not from the paired device it updates
    cy.get('.page-options input[type=text]').type('GRILLPLATS');
    // only the update card still names it
    cy.get('.card-header')
      .filter(':contains("Washing machine plug")')
      .should('have.length', 1);
    cy.get('[data-cy=matter-paired-device-save]')
      .i18n('integration.matter.device.updateInGladys')
      .click();

    cy.wait('@saveDevice').then(({ request }) => {
      const { body } = request;
      expect(body).to.have.property('id', 'device-id');
      expect(body).to.have.property('name', 'Washing machine plug');
      expect(body).to.have.property('room_id', 'room-id');
      expect(body.params.map(p => p.name)).to.include('ENERGY_INDEX_LAST_PROCESSED_feature-index-id');
    });
  });

  it('should find an update card by the name of the Gladys device', () => {
    visitWithPairedDevice({ ...pairedDevice, features: [indexFeature, powerFeature] });

    cy.get('.page-options input[type=text]').type('Washing');
    cy.get('[data-cy=matter-paired-device]')
      .should('have.length', 1)
      .find('.card-header')
      .should('contain', 'Washing machine plug');
  });

  it('should find a paired device without regard to case or accents, like the Gladys devices', () => {
    visitWithPairedDevice({
      ...pairedDevice,
      name: 'Legrand (Prise connectée) 2',
      features: [indexFeature, powerFeature]
    });

    cy.get('.page-options input[type=text]').type('PRISE CONNECTEE');
    cy.get('[data-cy=matter-paired-device]').should('have.length', 1);
  });

  it('should keep the name, the room and the core params of the device a re-paired device replaces', () => {
    const NEW_EXTERNAL_ID = 'matter:5678:2';
    const rePairedIndexFeature = {
      ...indexFeature,
      id: 'paired-index-id',
      external_id: `${NEW_EXTERNAL_ID}:index`,
      selector: 'paired-index'
    };
    visitWithPairedDevice({
      ...pairedDevice,
      external_id: NEW_EXTERNAL_ID,
      features: [rePairedIndexFeature]
    });
    cy.intercept({ method: 'POST', url: `${serverUrl}/api/v1/device` }, { statusCode: 500, body: {} }).as('saveDevice');

    cy.get('[data-cy=matter-paired-device-replace]').click();

    cy.wait('@saveDevice').then(({ request }) => {
      const { body } = request;
      expect(body).to.have.property('id', 'device-id');
      expect(body).to.have.property('selector', 'washing-machine-plug');
      expect(body).to.have.property('name', 'Washing machine plug');
      expect(body).to.have.property('room_id', 'room-id');
      expect(body).to.have.property('external_id', NEW_EXTERNAL_ID);
      // the feature takes over the id of the existing one, so the watermark named after it stays valid
      expect(body.features.map(f => f.id)).to.deep.equal(['feature-index-id']);
      expect(body.params).to.deep.equal([
        { name: 'UNIQUE_ID', value: 'unique-id' },
        { name: 'SERIAL_NUMBER', value: 'serial-number' },
        { id: 'param-3', name: 'ENERGY_INDEX_LAST_PROCESSED_feature-index-id', value: '2026-11-15T13:00:00.000Z' }
      ]);
    });
    // the save failed: the card still shows the paired device as Matter publishes it
    cy.get('[data-cy=matter-paired-device]')
      .find('.card-header')
      .should('contain', 'GRILLPLATS');
  });

  it('should name the existing device on the phone row of an update, and merge it when updating', () => {
    cy.viewport('iphone-x');
    visitWithPairedDevice({ ...pairedDevice, features: [indexFeature, powerFeature] });
    cy.intercept({ method: 'POST', url: `${serverUrl}/api/v1/device` }, req => {
      req.reply(req.body);
    }).as('saveDevice');

    // the search only matches the Matter name: the row is still an update of the Gladys device
    cy.get('[data-cy=integration-mobile-search]').type('GRILLPLATS');
    cy.get('[data-cy=matter-paired-device-row]')
      .should('have.length', 1)
      .and('contain', 'Washing machine plug')
      .and('not.contain', 'GRILLPLATS')
      .click();
    cy.get('[data-cy=integration-device-sheet]').should('contain', 'Washing machine plug');
    cy.get('[data-cy=integration-device-primary]')
      .i18n('integration.matter.device.updateInGladys')
      .click();

    cy.wait('@saveDevice').then(({ request }) => {
      const { body } = request;
      expect(body).to.have.property('id', 'device-id');
      expect(body).to.have.property('name', 'Washing machine plug');
      expect(body).to.have.property('room_id', 'room-id');
      expect(body.params.map(p => p.name)).to.include('ENERGY_INDEX_LAST_PROCESSED_feature-index-id');
    });
  });

  it('should suggest a readable name for a new device and its features, in the language of the user', () => {
    const i18n = Cypress.env('i18n');
    const outlet = number => ({
      name: `Gladys Labs (Living room plug) ${number}`,
      external_id: `matter:9999:${number}`,
      features: [
        {
          name: 'OnOff - 1',
          category: 'switch',
          type: 'binary',
          external_id: `matter:9999:${number}:6`,
          selector: `matter-9999-${number}-6`,
          read_only: false,
          keep_history: true,
          has_feedback: true,
          min: 0,
          max: 1
        }
      ],
      params: [],
      matter_naming: { product: 'Living room plug', role: 'outlet', index: number, count: 2, alone: false }
    });
    visitWithPairedDevice(outlet(2));
    cy.intercept({ method: 'POST', url: `${serverUrl}/api/v1/device` }, req => {
      req.reply(req.body);
    }).as('saveDevice');

    const suggestedName = `Living room plug – ${i18n.integration.matter.roles.outlet} 2`;
    cy.get('[data-cy=matter-paired-device]')
      .should('have.length', 1)
      .find('.card-header')
      .should('contain', suggestedName)
      .and('not.contain', 'Gladys Labs');
    cy.get('[data-cy=matter-paired-device-save]').click();

    cy.wait('@saveDevice').then(({ request }) => {
      const { body } = request;
      expect(body).to.have.property('name', suggestedName);
      expect(body.features[0]).to.have.property('name', i18n.deviceFeatureCategory.switch.binary);
      // the naming hints are not saved
      expect(body).to.not.have.property('matter_naming');
    });
  });

  it('should keep the names of the features already in Gladys when updating a device', () => {
    const i18n = Cypress.env('i18n');
    const renamedIndex = { ...indexFeature, name: 'Washing machine index' };
    visitWithPairedDevice(
      { ...pairedDevice, features: [{ ...indexFeature, name: 'ElectricalEnergy - 2 (Energy)' }, powerFeature] },
      { gladys: { ...gladysDevice, features: [renamedIndex] } }
    );
    cy.intercept({ method: 'POST', url: `${serverUrl}/api/v1/device` }, req => {
      req.reply(req.body);
    }).as('saveDevice');

    cy.get('[data-cy=matter-paired-device-save]').click();

    cy.wait('@saveDevice').then(({ request }) => {
      const { body } = request;
      expect(body.features.map(f => f.name)).to.deep.equal([
        'Washing machine index',
        i18n.deviceFeatureCategory['energy-sensor'].power
      ]);
    });
  });

  // A sensor added before as one device per endpoint (temperature on endpoint 1, humidity on
  // endpoint 2): Matter now publishes one device for the product
  // (server/services/matter/docs/names-and-nodes.md, A.4)
  const sensorFeature = (nodeId, endpoint, cluster, fields) => ({
    category: cluster === 1026 ? 'temperature-sensor' : 'humidity-sensor',
    type: 'decimal',
    external_id: `matter:${nodeId}:${endpoint}:${cluster}`,
    selector: `matter-${nodeId}-${endpoint}-${cluster}`,
    read_only: true,
    keep_history: true,
    has_feedback: false,
    min: -100,
    max: 100,
    ...fields
  });
  const sensorParams = [{ name: 'UNIQUE_ID', value: 'sensor-unique-id' }];
  const temperatureDevice = {
    id: 'temperature-device-id',
    name: 'Bedroom temperature',
    selector: 'bedroom-temperature',
    external_id: 'matter:1234:1',
    room_id: 'room-id',
    features: [sensorFeature(1234, 1, 1026, { id: 'temperature-id', name: 'Temperature', selector: 'bedroom-temp' })],
    params: sensorParams
  };
  const humidityDevice = {
    id: 'humidity-device-id',
    name: 'Bedroom humidity',
    selector: 'bedroom-humidity',
    external_id: 'matter:1234:2',
    room_id: 'room-id',
    features: [
      sensorFeature(1234, 2, 1029, {
        id: 'humidity-id',
        name: 'Humidity',
        selector: 'bedroom-hum',
        keep_history: false
      })
    ],
    params: sensorParams
  };
  const pairedSensor = (nodeId = 1234) => ({
    name: 'Gladys Labs (Sensor) 1',
    external_id: `matter:${nodeId}:1`,
    features: [
      sensorFeature(nodeId, 1, 1026, { name: 'TemperatureMeasurement - 1' }),
      sensorFeature(nodeId, 2, 1029, { name: 'RelativeHumidityMeasurement - 2' })
    ],
    params: sensorParams,
    matter_naming: { product: 'Sensor', role: 'temperature', index: 1, count: 1, alone: true }
  });

  // Like the server: the features of the devices move to the one kept, the devices left empty are gone
  const interceptRegroup = gladysDevices => {
    cy.intercept({ method: 'POST', url: `${serverUrl}/api/v1/service/matter/regroup` }, req => {
      const ids = [req.body.device, ...req.body.devices_to_regroup].map(({ id }) => id);
      const devices = ids.map(id => gladysDevices.find(gladysDev => gladysDev.id === id));
      const regroupedDevice = { ...devices[0], features: devices.flatMap(gladysDev => gladysDev.features) };
      const others = gladysDevices.filter(gladysDev => !ids.includes(gladysDev.id));
      gladysDevices.splice(0, gladysDevices.length, regroupedDevice, ...others);
      req.reply(regroupedDevice);
    }).as('regroup');
    cy.intercept({ method: 'POST', url: `${serverUrl}/api/v1/device` }, req => {
      req.reply(req.body);
    }).as('saveDevice');
    // a regroup never deletes a device itself
    cy.intercept({ method: 'DELETE', url: `${serverUrl}/api/v1/device/*` }, { body: {} }).as('deleteDevice');
  };
  const confirmRegroup = () => {
    cy.get('[data-cy=matter-paired-device-regroup]').click();
    cy.get('[data-cy=matter-regroup-confirm] [data-cy=confirm-sheet-confirm]').click();
  };

  it('should regroup the devices of a product, after a confirmation', () => {
    const i18n = Cypress.env('i18n');
    const gladysDevices = [temperatureDevice, humidityDevice];
    visitWithPairedDevice(pairedSensor(), { gladysDevices });
    interceptRegroup(gladysDevices);

    // the card names the device it is saved under and the device regrouped into it
    cy.get('[data-cy=matter-paired-device]')
      .should('have.length', 1)
      .find('.card-header')
      .should('contain', 'Bedroom temperature');
    cy.get('[data-cy=matter-paired-device-regroup-notice]')
      .should('contain', 'Bedroom humidity')
      .and('not.contain', 'Bedroom temperature');
    cy.get('[data-cy=matter-paired-device-save]').should('not.exist');

    // nothing is regrouped without a confirmation
    cy.get('[data-cy=matter-paired-device-regroup]')
      .i18n('integration.matter.device.regroup')
      .click();
    cy.get('[data-cy=matter-regroup-confirm]')
      .should('contain', i18n.integration.matter.device.regroupConfirmTitle)
      .and('contain', 'Bedroom humidity');
    cy.get('[data-cy=matter-regroup-confirm] [data-cy=confirm-sheet-cancel]').click();
    cy.get('[data-cy=matter-regroup-confirm]').should('not.exist');
    cy.get('@regroup.all').should('have.length', 0);

    confirmRegroup();

    cy.wait('@regroup').then(({ request }) => {
      expect(request.body).to.deep.equal({
        device: { id: 'temperature-device-id', external_id: 'matter:1234:1' },
        devices_to_regroup: [{ id: 'humidity-device-id', external_id: 'matter:1234:2' }]
      });
    });
    cy.wait('@saveDevice').then(({ request }) => {
      const { body } = request;
      // the device of the first endpoint is kept, with its name and its room
      expect(body).to.include({
        id: 'temperature-device-id',
        name: 'Bedroom temperature',
        room_id: 'room-id',
        external_id: 'matter:1234:1'
      });
      // the features of both endpoints are the ones already in Gladys, with their settings
      expect(body.features.map(f => [f.id, f.external_id, f.name, f.selector, f.keep_history])).to.deep.equal([
        ['temperature-id', 'matter:1234:1:1026', 'Temperature', 'bedroom-temp', true],
        ['humidity-id', 'matter:1234:2:1029', 'Humidity', 'bedroom-hum', false]
      ]);
    });
    cy.get('[data-cy=matter-paired-device]').should('not.exist');
    cy.get('@deleteDevice.all').should('have.length', 0);
  });

  it('should regroup into one of the devices when the one of the product is not in Gladys', () => {
    // only the endpoints 2 and 3 were added
    const thirdDevice = {
      ...humidityDevice,
      id: 'third-device-id',
      name: 'Bedroom humidity 2',
      selector: 'bedroom-humidity-2',
      external_id: 'matter:1234:3',
      features: [sensorFeature(1234, 3, 1029, { id: 'third-id', name: 'Humidity 2', selector: 'bedroom-hum-2' })]
    };
    const paired = pairedSensor();
    paired.features = [...paired.features, sensorFeature(1234, 3, 1029, { name: 'RelativeHumidityMeasurement - 3' })];
    const gladysDevices = [humidityDevice, thirdDevice];
    visitWithPairedDevice(paired, { gladysDevices });
    interceptRegroup(gladysDevices);

    cy.get('[data-cy=matter-paired-device-regroup-notice]')
      .should('contain', 'Bedroom humidity')
      .and('contain', 'Bedroom humidity 2');
    confirmRegroup();

    cy.wait('@regroup').then(({ request }) => {
      expect(request.body.device.id).to.equal('humidity-device-id');
      expect(request.body.devices_to_regroup.map(({ id }) => id)).to.deep.equal(['third-device-id']);
    });
    cy.wait('@saveDevice').then(({ request }) => {
      const { body } = request;
      expect(body).to.include({
        id: 'humidity-device-id',
        name: 'Bedroom humidity',
        external_id: 'matter:1234:1'
      });
      // the temperature is new to Gladys
      expect(body.features.map(f => f.id)).to.deep.equal([undefined, 'humidity-id', 'third-id']);
    });
  });

  it('should keep the ids and the electric meters of the features regrouped after a re-pairing', () => {
    // A metered power strip, added before as one device per outlet
    const energyFeature = (nodeId, outlet, type, suffix, fields) => ({
      name: `Outlet ${outlet} ${type}`,
      category: 'energy-sensor',
      type,
      external_id: `matter:${nodeId}:${outlet}:145${suffix}`,
      selector: `matter-${nodeId}-${outlet}-145${suffix}`,
      unit: 'kilowatt-hour',
      read_only: true,
      keep_history: true,
      has_feedback: false,
      min: 0,
      max: 1000000,
      ...fields
    });
    const outletFeatures = (nodeId, outlet, prefix, meterId) => [
      energyFeature(nodeId, outlet, 'index', '', { id: `${prefix}-index-${outlet}`, energy_parent_id: meterId }),
      energyFeature(nodeId, outlet, 'thirty-minutes-consumption', '_consumption', {
        id: `${prefix}-consumption-${outlet}`,
        energy_parent_id: `${prefix}-index-${outlet}`
      })
    ];
    const outletDevice = (outlet, meterId) => ({
      id: `outlet-${outlet}-id`,
      name: `Outlet ${outlet}`,
      selector: `outlet-${outlet}`,
      external_id: `matter:1234:${outlet}`,
      features: outletFeatures(1234, outlet, 'old', meterId),
      params: [{ name: 'UNIQUE_ID', value: 'strip-unique-id' }]
    });
    // the server does not know the devices of the former node: it puts every index under the main meter
    const pairedStrip = {
      name: 'Gladys Labs (Power strip) 1',
      external_id: 'matter:5678:1',
      features: [1, 2].flatMap(outlet => outletFeatures(5678, outlet, 'new', 'main-meter-id')),
      params: [{ name: 'UNIQUE_ID', value: 'strip-unique-id' }]
    };
    const gladysDevices = [outletDevice(1, 'main-meter-id'), outletDevice(2, null)];
    visitWithPairedDevice(pairedStrip, { gladysDevices });
    interceptRegroup(gladysDevices);

    confirmRegroup();

    cy.wait('@saveDevice').then(({ request }) => {
      const { body } = request;
      expect(body).to.include({ id: 'outlet-1-id', external_id: 'matter:5678:1' });
      expect(body.features.map(f => [f.id, f.energy_parent_id])).to.deep.equal([
        ['old-index-1', 'main-meter-id'],
        ['old-consumption-1', 'old-index-1'],
        ['old-index-2', null],
        ['old-consumption-2', 'old-index-2']
      ]);
      // the selectors are the ones of the former node, which the scenes and the dashboards use
      expect(body.features.map(f => f.selector)).to.deep.equal(
        [1, 2].flatMap(outlet => [`matter-1234-${outlet}-145`, `matter-1234-${outlet}-145_consumption`])
      );
    });
  });

  it('should lose nothing when the save which follows a regroup fails', () => {
    const gladysDevices = [temperatureDevice, humidityDevice];
    visitWithPairedDevice(pairedSensor(5678), { gladysDevices });
    interceptRegroup(gladysDevices);
    cy.intercept(
      { method: 'POST', url: `${serverUrl}/api/v1/device`, times: 1 },
      { statusCode: 422, body: { status: 422, message: 'validation error' } }
    ).as('failedSave');

    confirmRegroup();
    cy.wait('@regroup');
    cy.wait('@failedSave');

    // the devices are regrouped: the one kept is replaced like any other one
    cy.get('[data-cy=matter-paired-device]').i18n('integration.matter.error.validationError');
    cy.get('[data-cy=matter-paired-device-regroup]').should('not.exist');
    cy.get('[data-cy=matter-paired-device-replace]').click();
    cy.wait('@saveDevice').then(({ request }) => {
      const { body } = request;
      expect(body).to.include({ id: 'temperature-device-id', external_id: 'matter:5678:1' });
      expect(body.features.map(f => [f.id, f.name, f.selector, f.keep_history])).to.deep.equal([
        ['temperature-id', 'Temperature', 'bedroom-temp', true],
        ['humidity-id', 'Humidity', 'bedroom-hum', false]
      ]);
    });
    cy.get('@regroup.all').should('have.length', 1);
  });

  it('should regroup nothing when the devices to regroup changed since the page was loaded', () => {
    // a third endpoint, added to Gladys as a device of its own while the page is open
    const extraDevice = {
      id: 'extra-device-id',
      name: 'Bedroom humidity 2',
      selector: 'bedroom-humidity-2',
      external_id: 'matter:1234:3',
      room_id: 'room-id',
      features: [sensorFeature(1234, 3, 1029, { id: 'extra-id', name: 'Humidity 2' })],
      params: sensorParams
    };
    const paired = pairedSensor();
    paired.features = [...paired.features, sensorFeature(1234, 3, 1029, { name: 'RelativeHumidityMeasurement - 3' })];
    const gladysDevices = [temperatureDevice, humidityDevice];
    visitWithPairedDevice(paired, { gladysDevices });
    interceptRegroup(gladysDevices);

    cy.get('[data-cy=matter-paired-device-regroup-notice]')
      .should('contain', 'Bedroom humidity')
      .and('not.contain', 'Bedroom humidity 2');
    cy.get('[data-cy=matter-paired-device-regroup]').click();
    cy.get('[data-cy=matter-regroup-confirm]').should('not.contain', 'Bedroom humidity 2');
    cy.then(() => gladysDevices.push(extraDevice));
    cy.get('[data-cy=matter-regroup-confirm] [data-cy=confirm-sheet-confirm]').click();

    // the device the confirmation did not name is not regrouped, nor any other
    cy.get('[data-cy=matter-paired-device]').i18n('integration.matter.error.regroupDevicesChanged');
    cy.get('[data-cy=matter-paired-device-regroup-notice]').should('contain', 'Bedroom humidity 2');
    cy.get('@regroup.all').should('have.length', 0);
    cy.get('@saveDevice.all').should('have.length', 0);

    // confirmed again, with the list as it is now
    cy.get('[data-cy=matter-paired-device-regroup]').click();
    cy.get('[data-cy=matter-regroup-confirm]').should('contain', 'Bedroom humidity 2');
    cy.get('[data-cy=matter-regroup-confirm] [data-cy=confirm-sheet-confirm]').click();
    cy.wait('@regroup').then(({ request }) => {
      expect(request.body.devices_to_regroup.map(({ id }) => id)).to.deep.equal([
        'humidity-device-id',
        'extra-device-id'
      ]);
    });
    cy.wait('@saveDevice');
  });

  it('should tell why the server refused to regroup', () => {
    visitWithPairedDevice(pairedSensor(), { gladysDevices: [temperatureDevice, humidityDevice] });
    cy.intercept(
      { method: 'POST', url: `${serverUrl}/api/v1/service/matter/regroup` },
      { statusCode: 409, body: { status: 409, code: 'CONFLICT', error: 'MATTER_REGROUP_DUPLICATE_FEATURES' } }
    ).as('regroup');
    cy.intercept({ method: 'POST', url: `${serverUrl}/api/v1/device` }, req => {
      req.reply(req.body);
    }).as('saveDevice');

    confirmRegroup();

    cy.wait('@regroup');
    cy.get('[data-cy=matter-paired-device]').i18n('integration.matter.error.regroupDuplicateFeatures');
    cy.get('@saveDevice.all').should('have.length', 0);
    cy.get('[data-cy=matter-paired-device-regroup]').should('exist');
  });

  it('should keep the features of every endpoint when a regrouped device is re-paired', () => {
    const regroupedDevice = {
      ...temperatureDevice,
      name: 'Bedroom sensor',
      features: [...temperatureDevice.features, ...humidityDevice.features]
    };
    visitWithPairedDevice(pairedSensor(5678), { gladysDevices: [regroupedDevice] });
    cy.intercept({ method: 'POST', url: `${serverUrl}/api/v1/device` }, req => {
      req.reply(req.body);
    }).as('saveDevice');

    // the device of the former node is replaced, there is nothing to regroup
    cy.get('[data-cy=matter-paired-device-regroup]').should('not.exist');
    cy.get('[data-cy=matter-paired-device-replace]').click();

    cy.wait('@saveDevice').then(({ request }) => {
      const { body } = request;
      expect(body).to.have.property('id', 'temperature-device-id');
      expect(body).to.have.property('name', 'Bedroom sensor');
      expect(body).to.have.property('external_id', 'matter:5678:1');
      // the feature of endpoint 2 keeps its id and its history too
      expect(body.features.map(f => f.external_id)).to.deep.equal(['matter:5678:1:1026', 'matter:5678:2:1029']);
      expect(body.features.map(f => f.id)).to.deep.equal(['temperature-id', 'humidity-id']);
      expect(body.features.map(f => f.name)).to.deep.equal(['Temperature', 'Humidity']);
    });
  });

  it('should regroup the devices of a product from its phone row, after a confirmation', () => {
    cy.viewport('iphone-x');
    const gladysDevices = [temperatureDevice, humidityDevice];
    visitWithPairedDevice(pairedSensor(), { gladysDevices });
    interceptRegroup(gladysDevices);

    cy.get('[data-cy=matter-paired-device-row]')
      .should('have.length', 1)
      .and('contain', 'Bedroom temperature')
      .click();
    cy.get('[data-cy=matter-paired-device-regroup-notice]').should('contain', 'Bedroom humidity');
    cy.get('[data-cy=integration-device-primary]')
      .i18n('integration.matter.device.regroup')
      .click();
    cy.get('[data-cy=integration-device-primary-confirm]').should('contain', 'Bedroom humidity');
    cy.get('[data-cy=integration-device-primary-confirm] [data-cy=confirm-sheet-confirm]').click();

    cy.wait('@regroup').then(({ request }) => {
      expect(request.body.devices_to_regroup).to.deep.equal([
        { id: 'humidity-device-id', external_id: 'matter:1234:2' }
      ]);
    });
    cy.wait('@saveDevice').then(({ request }) => {
      const { body } = request;
      expect(body).to.have.property('id', 'temperature-device-id');
      expect(body.features.map(f => f.id)).to.deep.equal(['temperature-id', 'humidity-id']);
    });
  });

  it('should show live when a device becomes unavailable, and why', () => {
    const i18n = Cypress.env('i18n');
    visitWithPairedDevice(pairedDevice, {
      nodes: [
        { node_id: '1234', is_connected: true, status: 'connected', available: true, unreachable_device_paths: [] }
      ]
    });
    cy.contains('.col-md-6', 'Washing machine plug')
      .find('[data-cy=matter-device-unavailable]')
      .should('not.exist');

    cy.waitForWebSocket();
    cy.sendWebSocket({
      type: 'matter.node-status-changed',
      payload: { node_id: '1234', status: 'disconnected', available: false, unreachable_device_paths: [] }
    });
    cy.contains('.col-md-6', 'Washing machine plug')
      .find('[data-cy=matter-device-unavailable]')
      .should('contain', i18n.integration.matter.device.unavailable)
      .and('have.attr', 'title', i18n.integration.matter.device.unavailableReason['node-offline']);

    // the node is back, but its bridge can not reach the device
    cy.sendWebSocket({
      type: 'matter.node-status-changed',
      payload: { node_id: '1234', status: 'connected', available: true, unreachable_device_paths: ['2'] }
    });
    cy.contains('.col-md-6', 'Washing machine plug')
      .find('[data-cy=matter-device-unavailable]')
      .should('have.attr', 'title', i18n.integration.matter.device.unavailableReason['bridged-unreachable']);

    cy.sendWebSocket({
      type: 'matter.node-status-changed',
      payload: { node_id: '1234', status: 'connected', available: true, unreachable_device_paths: [] }
    });
    cy.contains('.col-md-6', 'Washing machine plug')
      .find('[data-cy=matter-device-unavailable]')
      .should('not.exist');
  });
});

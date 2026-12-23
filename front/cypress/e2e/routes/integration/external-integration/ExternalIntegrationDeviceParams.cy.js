// The technical parameters of an external integration device hide the password of
// a URL param: a camera publishes its stream as CAMERA_URL =
// rtsp://user:password@host/..., which the server needs in clear to open the live
// view. The password is hidden on screen only (device and discover pages, desktop
// card and phone sheet), the device keeps it. The integration is stubbed (it would
// need an installed Docker container), everything else is the real app.
const SELECTOR = 'ext-dev-ip-cameras';
const DEVICES_URL = `/dashboard/integration/device/external/${SELECTOR}`;
const DISCOVER_URL = `${DEVICES_URL}/discover`;
const PASSWORD = 'MySecret42';
const CAMERA_URL = `rtsp://admin:${PASSWORD}@192.168.101.119:554/h264Preview_01_main`;
const HIDDEN_CAMERA_URL = 'rtsp://admin:••••••@192.168.101.119:554/h264Preview_01_main';
const PHONE = 'iphone-x';

const INTEGRATION = {
  id: '4e1d2c3b-6a5f-4b7e-9d8c-1a2b3c4d5e03',
  name: 'IP cameras',
  selector: SELECTOR,
  type: 'external',
  status: 'RUNNING',
  running: true,
  version: '1.0.0',
  granted_devices: [],
  manifest: {
    name: 'IP cameras',
    type: 'device',
    version: '1.0.0'
  }
};

const PARAMS = [
  { name: 'CAMERA_URL', value: CAMERA_URL },
  { name: 'IP_ADDRESS', value: '192.168.101.119' }
];

const imageFeature = deviceSelector => ({
  name: 'Camera image',
  selector: `${deviceSelector}-image`,
  external_id: `ext:${SELECTOR}:${deviceSelector}:image`,
  category: 'camera',
  type: 'image',
  read_only: true,
  keep_history: false,
  has_feedback: false,
  min: 0,
  max: 0
});

const CAMERA = {
  id: '7c6b5a4d-3e2f-4a1b-8c9d-0e1f2a3b4c03',
  name: 'Doorbell camera',
  selector: 'doorbell-camera',
  external_id: `ext:${SELECTOR}:doorbell-camera`,
  service_id: INTEGRATION.id,
  room_id: null,
  created_at: '2026-10-01T08:00:00.000Z',
  params: PARAMS,
  features: [
    {
      ...imageFeature('doorbell-camera'),
      id: '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d03',
      created_at: '2026-10-01T08:00:00.000Z'
    }
  ]
};

const DISCOVERED = [
  {
    name: 'Garden camera',
    selector: 'garden-camera',
    external_id: `ext:${SELECTOR}:garden-camera`,
    created: false,
    params: PARAMS,
    features: [imageFeature('garden-camera')]
  }
];

const expectHiddenPassword = () => {
  cy.get('body').should('contain', HIDDEN_CAMERA_URL);
  cy.get('body').should('contain', '192.168.101.119');
  cy.get('body').should('not.contain', PASSWORD);
};

describe('External integration - device technical parameters', () => {
  beforeEach(() => {
    cy.login();

    cy.intercept('GET', `**/api/v1/external_integration/${SELECTOR}`, INTEGRATION).as('getIntegration');
    cy.intercept('GET', `**/api/v1/service/${SELECTOR}/device*`, [CAMERA]).as('getDevices');
    cy.intercept('GET', `**/api/v1/external_integration/${SELECTOR}/discovered_device`, DISCOVERED).as('getDiscovered');
    cy.intercept('GET', '**/api/v1/device/*/states_size', { features: [] });
    cy.intercept('POST', '**/api/v1/device', req => {
      req.reply(CAMERA);
    }).as('saveDevice');
  });

  it('hides the password of the camera URL on a device card and keeps it on save', () => {
    cy.visit(DEVICES_URL);
    cy.wait(['@getIntegration', '@getDevices']);

    cy.contains('a', 'integration.externalIntegration.deviceParams.title').click();

    cy.contains('td', 'CAMERA_URL')
      .next()
      .should('have.text', HIDDEN_CAMERA_URL);
    cy.contains('td', 'IP_ADDRESS')
      .next()
      .should('have.text', '192.168.101.119');
    cy.get('body').should('not.contain', PASSWORD);

    // display only: the device sent back to the server still holds the password
    cy.contains('button', 'integration.externalIntegration.device.saveButton').click();
    cy.wait('@saveDevice').then(({ request }) => {
      const body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
      expect(body.params).to.deep.include({ name: 'CAMERA_URL', value: CAMERA_URL });
    });
  });

  it('hides the password of the camera URL on a discovered device card', () => {
    cy.visit(DISCOVER_URL);
    cy.wait(['@getIntegration', '@getDiscovered']);

    cy.contains('a', 'integration.externalIntegration.deviceParams.title').click();

    cy.contains('td', 'CAMERA_URL')
      .next()
      .should('have.text', HIDDEN_CAMERA_URL);
    cy.get('body').should('not.contain', PASSWORD);
  });

  it('hides the password of the camera URL in the sheet of a device on a phone', () => {
    cy.viewport(PHONE);
    cy.visit(DEVICES_URL);
    cy.wait(['@getIntegration', '@getDevices']);

    cy.get('[data-cy=external-devices-mobile]').should('exist');
    cy.get('[data-cy=external-device-row]').click();
    cy.get('[data-cy=integration-device-details-toggle]').click();
    cy.get('[data-cy=integration-device-details]').should('exist');
    expectHiddenPassword();
  });

  it('hides the password of the camera URL in the sheet of a discovered device on a phone', () => {
    cy.viewport(PHONE);
    cy.visit(DISCOVER_URL);
    cy.wait(['@getIntegration', '@getDiscovered']);

    cy.get('[data-cy=external-discover-mobile]').should('exist');
    cy.get('[data-cy=external-discovered-row]').click();
    cy.get('[data-cy=integration-device-details-toggle]').click();
    cy.get('[data-cy=integration-device-details]').should('exist');
    expectHiddenPassword();
  });
});

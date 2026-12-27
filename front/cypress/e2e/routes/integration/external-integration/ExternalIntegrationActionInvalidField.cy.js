// A field of an action refused by the core is named by its label, in the
// language of the user, never by the technical wording of the 422. The
// integration is stubbed (it would need an installed Docker container), the
// refusals are the ones `externalIntegration.runAction` really answers.
const SELECTOR = 'ext-dev-tv';
const CONFIG_URL = `/dashboard/integration/device/external/${SELECTOR}/config`;

const INTEGRATION = {
  id: '6c1b3f0e-2a4d-4b8e-9f3a-1d2c3b4a5e02',
  name: 'TV',
  selector: SELECTOR,
  type: 'external',
  status: 'RUNNING',
  running: true,
  version: '1.0.0',
  granted_devices: [],
  manifest: {
    name: 'TV',
    type: 'device',
    version: '1.0.0',
    actions: [
      {
        key: 'pair',
        label: { en: 'Pair the TV', fr: 'Associer la TV' },
        fields: [
          {
            key: 'address',
            type: 'string',
            required: true,
            label: { en: 'TV address', fr: 'Adresse de la TV' }
          },
          {
            key: 'port',
            type: 'number',
            max: 65535,
            label: { en: 'TV port', fr: 'Port de la TV' }
          }
        ]
      }
    ]
  }
};

describe('External integration - action refused by the core', () => {
  const runRefusedAction = properties => {
    cy.intercept('POST', `**/api/v1/external_integration/${SELECTOR}/action/pair`, {
      statusCode: 422,
      body: { status: 422, code: 'UNPROCESSABLE_ENTITY', properties }
    }).as('runAction');
    cy.contains('button', 'integration.externalIntegration.actions.runButton').click();
    cy.wait('@runAction');
  };

  beforeEach(() => {
    cy.login();
    cy.intercept('GET', `**/api/v1/external_integration/${SELECTOR}`, INTEGRATION).as('getIntegration');
    cy.intercept('GET', `**/api/v1/external_integration/${SELECTOR}/config`, {
      config: {},
      configured_secrets: []
    }).as('getConfig');
    cy.visit(CONFIG_URL);
    cy.wait('@getIntegration');
  });

  it('names an empty required field by its label', () => {
    runRefusedAction('fields.address: required');
    cy.get('.alert-danger')
      .should('contain', 'Invalid value: TV address')
      .and('not.contain', 'fields.address');
  });

  it('names a field with a refused value by its label', () => {
    cy.get('#config_port').type('70000');
    runRefusedAction('config.port: must be <= 65535');
    cy.get('.alert-danger')
      .should('contain', 'Invalid value: TV port')
      .and('not.contain', 'config.port');
  });

  it('keeps the message of an integration that refused the action', () => {
    runRefusedAction('The TV did not answer');
    cy.get('.alert-danger').should('contain', 'The TV did not answer');
  });
});

// Installing again an integration whose last devices are still being deleted in
// the background: the server refuses, the page says why and links to the jobs.
// The store is stubbed (it lives on the internet), the page is real.
const STORE_SLUG = 'prohand/gladys-vigieau';

const STORE_INTEGRATION = {
  store_slug: STORE_SLUG,
  manifest: {
    name: 'VigiEau',
    type: 'device',
    version: '3.5.0',
    docker_image: 'ghcr.io/prohand/gladys-vigieau:3.5.0',
    description: { en: 'Water restrictions', fr: 'Restrictions d’eau' }
  },
  github: {},
  compatible: true,
  installed: false,
  installed_selector: null,
  update_available: false
};

const i18n = key => `integration.externalIntegration.install.${key}`;

describe('External integration - install during its uninstall', () => {
  beforeEach(() => {
    cy.login();
    cy.intercept('GET', '**/api/v1/external_integration/store/integration*', STORE_INTEGRATION).as('getStore');
    cy.intercept('GET', '**/api/v1/external_integration', []);
  });

  it('says that the uninstall is still in progress', () => {
    cy.intercept('POST', '**/api/v1/external_integration', {
      statusCode: 409,
      body: { status: 409, code: 'CONFLICT', error: 'EXTERNAL_INTEGRATION_UNINSTALL_IN_PROGRESS' }
    }).as('install');
    cy.visit(`/dashboard/integration/device/external-install/${STORE_SLUG}`);
    cy.wait('@getStore');
    cy.contains('button', i18n('installButton')).click();
    cy.wait('@install');

    cy.get('.alert-danger a[href="/dashboard/settings/jobs"]').should('be.visible');
    cy.contains('.alert-danger', i18n('installError')).should('not.exist');
  });

  it('keeps the generic message for another refusal', () => {
    cy.intercept('POST', '**/api/v1/external_integration', {
      statusCode: 409,
      body: { status: 409, code: 'CONFLICT', error: 'EXTERNAL_INTEGRATION_ALREADY_INSTALLED' }
    }).as('install');
    cy.visit(`/dashboard/integration/device/external-install/${STORE_SLUG}`);
    cy.wait('@getStore');
    cy.contains('button', i18n('installButton')).click();
    cy.wait('@install');

    cy.contains('.alert-danger', i18n('installError')).should('be.visible');
    cy.get('.alert-danger a[href="/dashboard/settings/jobs"]').should('not.exist');
  });
});

// The uninstall confirmation of the supervision screen: uninstalling an
// integration deletes the devices it created, with their history. The
// integration is stubbed (it would need an installed Docker container), the
// page and its requests are real.
const SELECTOR = 'ext-prohand-gladys-vigieau';
const SUPERVISION_URL = `/dashboard/integration/device/external/${SELECTOR}/supervision`;

const INTEGRATION = {
  id: '9a4e1c2b-3d5f-4a6b-8c7d-0e1f2a3b4c5d',
  name: SELECTOR,
  selector: SELECTOR,
  type: 'external',
  status: 'RUNNING',
  version: '3.5.0',
  docker_image: 'ghcr.io/prohand/gladys-vigieau:3.5.0',
  store_slug: 'prohand/gladys-vigieau',
  granted_devices: [],
  containers: [],
  manifest: { name: 'VigiEau', type: 'device', version: '3.5.0' },
  update_available: false,
  latest_version: '3.5.0'
};

// the translated sentence, interpolated: what the confirmation must read
const sentence = (key, fields = {}) =>
  Object.keys(fields).reduce(
    (text, field) => text.replace(`{{${field}}}`, fields[field]),
    key.split('.').reduce((node, part) => node[part], Cypress.env('i18n').integration.externalIntegration.supervision)
  );

describe('External integration - uninstall', () => {
  beforeEach(() => {
    cy.login();
    cy.intercept('GET', `**/api/v1/external_integration/${SELECTOR}`, INTEGRATION).as('getIntegration');
    cy.intercept('GET', '**/api/v1/external_integration', [INTEGRATION]);
  });

  it('says that the devices of the integration are deleted with it, and how many', () => {
    cy.intercept('GET', `**/api/v1/service/${SELECTOR}/device`, [
      { selector: 'vigieau-restriction-paris' },
      { selector: 'vigieau-restriction-lyon' }
    ]).as('getDevices');
    cy.intercept('DELETE', `**/api/v1/external_integration/${SELECTOR}`, { success: true }).as('uninstall');
    cy.visit(SUPERVISION_URL);
    cy.wait('@getIntegration');

    cy.contains('button', 'integration.externalIntegration.supervision.uninstallButton').click();
    cy.wait('@getDevices');

    cy.get('.alert-danger')
      .should('contain', sentence('uninstallWarning'))
      .and('contain', sentence('uninstallDevicesCount.other', { count: 2 }));
    // a device with a long history is deleted in the background: the jobs page follows it
    cy.get('.alert-danger a[href="/dashboard/settings/jobs"]').should('be.visible');

    cy.contains('button', 'integration.externalIntegration.supervision.confirmUninstallButton').click();
    cy.wait('@uninstall');
    // back to the integrations, the uninstalled one is gone
    cy.location('pathname').should('not.contain', SELECTOR);
  });

  it('still warns about the devices when their number cannot be read', () => {
    cy.intercept('GET', `**/api/v1/service/${SELECTOR}/device`, { statusCode: 500, body: {} }).as('getDevices');
    cy.visit(SUPERVISION_URL);
    cy.wait('@getIntegration');

    cy.contains('button', 'integration.externalIntegration.supervision.uninstallButton').click();
    cy.wait('@getDevices');

    cy.get('.alert-danger').should('contain', sentence('uninstallWarning'));
    cy.get('.alert-danger a[href="/dashboard/settings/jobs"]').should('not.exist');
  });
});

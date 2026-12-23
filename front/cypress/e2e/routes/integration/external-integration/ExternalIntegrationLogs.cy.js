// The integration is stubbed (it would need an installed Docker container),
// everything else is the real app.
const SELECTOR = 'ext-dev-pellets';

describe('External integration - logs', () => {
  it('shows the time of the logs in the time zone of the browser', () => {
    cy.login();
    cy.intercept('GET', `**/api/v1/external_integration/${SELECTOR}`, {
      name: 'Pellets',
      selector: SELECTOR,
      type: 'external',
      status: 'RUNNING',
      running: true,
      version: '1.0.0',
      granted_devices: [],
      manifest: { name: 'Pellets', type: 'device', version: '1.0.0' }
    });
    cy.intercept('GET', `**/api/v1/external_integration/${SELECTOR}/logs*`, {
      logs: '[2026-12-23T19:21:43.390Z] [INFO] Ready\nno time here'
    });
    cy.visit(`/dashboard/integration/device/external/${SELECTOR}/logs`);

    const hours = String(new Date('2026-12-23T19:21:43.390Z').getHours()).padStart(2, '0');
    cy.get('pre')
      .invoke('text')
      .should(
        'match',
        new RegExp(
          `^\\[\\d{2}/\\d{2}/2026 ${hours}:\\d{2}:43\\.390 [+-]\\d{2}:\\d{2}\\] \\[INFO\\] Ready\\nno time here$`
        )
      );
  });
});

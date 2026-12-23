// With its night mode on, the house-view box swaps to the night drawing of its
// gallery image while the sun is below the horizon of the configured house,
// and keeps the day image otherwise. With the night mode off, it never asks
// for the sun.
const BOX_NAME = 'House night';

const sunReply = elevation => ({
  elevation,
  sunrise: '2026-12-23T07:45:00.000Z',
  sunset: '2026-12-23T16:20:00.000Z'
});

const boxImage = () => cy.get(`img[alt="${BOX_NAME}"]`);

describe('Dashboard house-view night image', () => {
  let dashboardSelector;

  const openDashboard = (nightMode, extra = {}, page = '') =>
    cy
      .request({
        method: 'POST',
        url: `${Cypress.env('serverUrl')}/api/v1/dashboard`,
        body: {
          name: 'House night',
          type: 'main',
          visibility: 'private',
          boxes: [
            {
              columns: [
                [
                  {
                    type: 'house-view',
                    name: BOX_NAME,
                    image: 'gallery:house-solar',
                    night_mode: nightMode,
                    house: Cypress.env('house').selector,
                    ...extra
                  }
                ]
              ]
            }
          ]
        }
      })
      .its('body.selector')
      .then(selector => {
        dashboardSelector = selector;
        cy.visit(`/dashboard/${selector}${page}`);
      });

  beforeEach(() => {
    cy.login();
  });

  afterEach(() => {
    if (dashboardSelector) {
      cy.request({
        method: 'DELETE',
        url: `${Cypress.env('serverUrl')}/api/v1/dashboard/${dashboardSelector}`
      });
      dashboardSelector = null;
    }
  });

  it('shows the night image only while the sun is down', () => {
    cy.intercept('GET', '**/api/v1/house/*/sun', sunReply(25)).as('sun');
    openDashboard(true);
    cy.wait('@sun');
    boxImage()
      .invoke('attr', 'src')
      .then(daySrc => {
        cy.intercept('GET', '**/api/v1/house/*/sun', sunReply(-8)).as('sun');
        cy.reload();
        cy.wait('@sun');
        boxImage()
          .invoke('attr', 'src')
          .should('not.equal', daySrc)
          // the night drawing: its file, or its lit window colour once inlined by the build
          .and('match', /house-solar-night|%23ffd27a/);
      });
  });

  it('keeps the day image when the house has no coordinates', () => {
    cy.intercept('GET', '**/api/v1/house/*/sun', sunReply(25)).as('sun');
    openDashboard(true);
    cy.wait('@sun');
    boxImage()
      .invoke('attr', 'src')
      .then(daySrc => {
        cy.intercept('GET', '**/api/v1/house/*/sun', { statusCode: 400, body: {} }).as('sun');
        cy.reload();
        cy.wait('@sun');
        boxImage().should('have.attr', 'src', daySrc);
      });
  });

  it('never asks for the sun with the night mode off', () => {
    cy.intercept('GET', '**/api/v1/house/*/sun', sunReply(-8)).as('sun');
    openDashboard(false);
    boxImage().should('be.visible');
    cy.get('@sun.all').should('have.length', 0);
  });

  it('turns the night mode on for a new box', () => {
    cy.request({
      method: 'POST',
      url: `${Cypress.env('serverUrl')}/api/v1/dashboard`,
      body: {
        name: 'House night',
        type: 'main',
        visibility: 'private',
        boxes: [{ columns: [[{ type: 'house-view' }]] }]
      }
    })
      .its('body.selector')
      .then(selector => {
        dashboardSelector = selector;
        cy.visit(`/dashboard/${selector}/edit`);
      });
    cy.get('[data-cy="edit-box-0-0"]').click();
    cy.get('[data-cy="edit-panel"] img[alt="house-solar"]').click();
    cy.get('[data-cy="edit-panel"] .custom-switch-input').should('be.checked');
  });

  it('keeps the day image when the uploaded night image fails to load', () => {
    cy.intercept('GET', '**/api/v1/dashboard_asset/*', { statusCode: 404, body: {} }).as('asset');
    cy.intercept('GET', '**/api/v1/house/*/sun', sunReply(25)).as('sun');
    openDashboard(true, { image_night: 'asset:7a6b1e2c-3d4f-4a5b-8c9d-0e1f2a3b4c5d' });
    cy.wait(['@asset', '@sun']);
    boxImage()
      .invoke('attr', 'src')
      .then(daySrc => {
        // at night, the failed night image leaves the day image in place of the box error
        cy.intercept('GET', '**/api/v1/house/*/sun', sunReply(-8)).as('sun');
        cy.reload();
        cy.wait(['@asset', '@sun']);
        boxImage()
          .should('be.visible')
          .and('have.attr', 'src', daySrc);
      });
  });

  it('clears the house when the empty option is picked, and still saves', () => {
    openDashboard(true, {}, '/edit');
    cy.get('[data-cy="edit-box-0-0"]').click();
    cy.get('[data-cy="edit-panel"] select').select('');
    cy.intercept('PATCH', '**/api/v1/dashboard/*').as('saveDashboard');
    cy.contains('.btn-outline-primary', 'dashboard.editDashboardSaveButton').click();
    cy.wait('@saveDashboard').then(({ request, response }) => {
      expect(request.body.boxes[0].columns[0][0]).not.to.have.property('house');
      expect(response.statusCode).to.equal(200);
    });
  });

  it('shows the day image without waiting for a slow night image', () => {
    // the night asset answers long after the default Cypress timeout
    cy.intercept('GET', '**/api/v1/dashboard_asset/*', { statusCode: 404, body: {}, delay: 20000 });
    cy.intercept('GET', '**/api/v1/house/*/sun', sunReply(25));
    openDashboard(true, { image_night: 'asset:7a6b1e2c-3d4f-4a5b-8c9d-0e1f2a3b4c5d' });
    boxImage().should('be.visible');
  });

  it('does not load the night image with the night mode off', () => {
    cy.intercept('GET', '**/api/v1/dashboard_asset/*', { statusCode: 404, body: {} }).as('asset');
    openDashboard(false, { image_night: 'asset:7a6b1e2c-3d4f-4a5b-8c9d-0e1f2a3b4c5d' });
    boxImage().should('be.visible');
    cy.get('@asset.all').should('have.length', 0);
  });
});

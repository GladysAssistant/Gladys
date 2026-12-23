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

  const openDashboard = nightMode =>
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
                    house: Cypress.env('house').selector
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
        cy.visit(`/dashboard/${selector}`);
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
          .should('not.equal', daySrc);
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
});

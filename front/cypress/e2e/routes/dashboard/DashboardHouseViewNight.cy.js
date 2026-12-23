// The house-view box swaps to its night image while the sun is below the
// horizon of the configured house, and keeps the day image otherwise.
const BOX_NAME = 'House night';

const sunReply = elevation => ({
  elevation,
  sunrise: '2026-12-23T07:45:00.000Z',
  sunset: '2026-12-23T16:20:00.000Z'
});

const boxImage = () => cy.get(`img[alt="${BOX_NAME}"]`);

describe('Dashboard house-view night image', () => {
  let dashboardSelector;

  beforeEach(() => {
    cy.login();
    cy.request({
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
                  image_night: 'gallery:house-modern',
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
      });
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
    cy.visit(`/dashboard/${dashboardSelector}`);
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
    cy.visit(`/dashboard/${dashboardSelector}`);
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
});

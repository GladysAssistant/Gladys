describe('Dashboard Energy Consumption Box', () => {
  const serverUrl = Cypress.env('serverUrl');
  // the label of the button follows the language of the user
  const costButton = currency =>
    Cypress.env('i18n').dashboard.boxes.energyConsumption.currency.replace('{{currency}}', currency);

  beforeEach(() => {
    cy.login();
    cy.request({
      method: 'POST',
      url: `${serverUrl}/api/v1/dashboard`,
      body: {
        name: 'Test',
        type: 'test',
        selector: 'test',
        visibility: 'private',
        boxes: [[], [{ type: 'energy-consumption', title: 'Costs', device_features: ['plug-cost'] }], []]
      }
    });
  });

  afterEach(() => {
    cy.request({ method: 'DELETE', url: `${serverUrl}/api/v1/dashboard/test` });
  });

  // the costs of a plug, in the currency unit the server resolved
  const visitWithCurrency = currencyUnit => {
    cy.intercept('GET', `${serverUrl}/api/v1/device_feature/energy_consumption*`, req =>
      req.reply([
        {
          device: { name: 'Plug' },
          deviceFeature: { name: 'Plug cost', selector: 'plug-cost', currency_unit: currencyUnit },
          values: [{ created_at: new Date().toISOString(), sum_value: 12.5 }]
        }
      ])
    ).as('loadCosts');
    cy.visit('/dashboard/test');
    cy.wait('@loadCosts');
  };

  it('Should show the costs in the currency of the contract', () => {
    visitWithCurrency('CHF');
    cy.contains('h3', '12.50 CHF').should('exist');
    cy.contains('button', costButton('CHF')).should('exist');
    cy.get('.apexcharts-yaxis-label')
      .should('contain', ' CHF')
      .and('not.contain', '€');
  });

  it('Should show the costs in euros', () => {
    visitWithCurrency('euro');
    cy.contains('h3', '12.50 €').should('exist');
    cy.contains('button', costButton('€')).should('exist');
    cy.get('.apexcharts-yaxis-label').should('contain', '€');
  });
});

// Enlarged view of the chart box (docs/specs/dashboard-flexible-layout-and-widgets.md, L).
// The history is stubbed — it would need device states in DuckDB — and everything else is the
// real app: the card, its enlarge button, the sheet, the table of the series and the zoom.
const STATES_URL = '**/api/v1/device_feature/aggregated_states*';
const HOUR = 60 * 60 * 1000;
const NB_POINTS = 25;

// One series of the period that ends now: `times` are the hours of its points, from the start
// of a 24-hour period
const buildFeature = (name, times, valueAt) => {
  const end = Math.floor(Date.now() / HOUR) * HOUR;
  return {
    device: { name },
    deviceFeature: { name, selector: name.toLowerCase().replace(' ', '-'), unit: 'celsius' },
    values: times.map((time, index) => ({
      created_at: new Date(end - (NB_POINTS - 1 - time) * HOUR).toISOString(),
      value: valueAt(index)
    }))
  };
};

const EVERY_HOUR = Array.from({ length: NB_POINTS }, (unused, index) => index);

// Two series over the last 24 hours, one point an hour: the first one climbs from 10 to 34, the
// second one stays at 5 and peaks at 50 in its middle
const buildStates = () => [
  buildFeature('Living room', EVERY_HOUR, index => 10 + index),
  buildFeature('Bedroom', EVERY_HOUR, index => (index === 12 ? 50 : 5))
];

// A selection dragged on the plot, from and to a share of its width
const dragOnChart = (fromRatio, toRatio) =>
  cy.get('[data-cy="chart-expanded"] .apexcharts-svg').then($svg => {
    const grid = $svg.find('.apexcharts-grid')[0].getBoundingClientRect();
    const at = ratio => ({
      clientX: grid.left + grid.width * ratio,
      clientY: grid.top + grid.height / 2,
      which: 1,
      button: 0,
      force: true
    });
    cy.wrap($svg).trigger('mousedown', at(fromRatio));
    cy.wrap($svg).trigger('mousemove', at(fromRatio + (toRatio - fromRatio) / 2));
    cy.wrap($svg).trigger('mousemove', at(toRatio));
    cy.wrap($svg).trigger('mouseup', at(toRatio));
  });

const statsOfRow = index =>
  cy
    .get('[data-cy="chart-expanded-stats"] tbody tr')
    .eq(index)
    .find('td')
    .then($cells => [...$cells].map(cell => cell.innerText.trim()));

describe('Dashboard chart box: enlarged view', () => {
  let dashboardSelector;

  beforeEach(() => {
    cy.login();
    cy.intercept('GET', STATES_URL, request => request.reply(buildStates())).as('getStates');
    cy.request({
      method: 'POST',
      url: `${Cypress.env('serverUrl')}/api/v1/dashboard`,
      body: {
        name: 'Chart test',
        type: 'main',
        visibility: 'private',
        boxes: [
          {
            columns: [
              [
                {
                  type: 'chart',
                  chart_type: 'line',
                  title: 'Temperatures',
                  interval: 'last-day',
                  device_features: ['living-room', 'bedroom'],
                  units: ['celsius', 'celsius'],
                  display_variation: true
                }
              ],
              [],
              []
            ]
          }
        ]
      }
    }).then(response => {
      dashboardSelector = response.body.selector;
    });
  });

  afterEach(() => {
    cy.request({
      method: 'DELETE',
      url: `${Cypress.env('serverUrl')}/api/v1/dashboard/${dashboardSelector}`
    });
  });

  const openExpandedView = () => {
    cy.visit(`/dashboard/${dashboardSelector}`);
    cy.wait('@getStates');
    cy.get('[data-cy="chart-expand"]').click();
    cy.get('[data-cy="chart-expanded"]').should('be.visible');
  };

  it('opens on the period of the card, with the statistics of each series', () => {
    openExpandedView();
    // opening costs no request: the view shows what the card holds
    cy.get('@getStates.all').should('have.length', 1);
    cy.get('[data-cy="chart-expanded"]').within(() => {
      cy.contains('Temperatures');
      // the axes are drawn, whatever the card shows
      cy.get('.apexcharts-yaxis').should('exist');
      cy.get('[data-cy="chart-expanded-stats"] tbody tr').should('have.length', 2);
    });
    // min / average / max / last: the same decimals down a column, one more for the average
    statsOfRow(0).should('deep.equal', ['10', '22.0', '34', '34']);
    statsOfRow(1).should('deep.equal', ['5', '6.8', '50', '5']);
  });

  it('hides a series from its row, but never the last one shown', () => {
    openExpandedView();
    cy.get('[data-cy="chart-expanded"] .apexcharts-series').should('have.length', 2);
    cy.get('[data-cy="chart-expanded-stats"] tbody tr')
      .eq(1)
      .click();
    cy.get('[data-cy="chart-expanded-stats"] tbody tr')
      .eq(1)
      .find('button')
      .should('have.attr', 'aria-pressed', 'false');
    cy.get('[data-cy="chart-expanded"] .apexcharts-series').should('have.length', 1);
    // the last series stays
    cy.get('[data-cy="chart-expanded-stats"] tbody tr')
      .eq(0)
      .click();
    cy.get('[data-cy="chart-expanded-stats"] tbody tr')
      .eq(0)
      .find('button')
      .should('have.attr', 'aria-pressed', 'true');
    cy.get('[data-cy="chart-expanded"] .apexcharts-series').should('have.length', 1);
    // and a hidden one comes back
    cy.get('[data-cy="chart-expanded-stats"] tbody tr')
      .eq(1)
      .click();
    cy.get('[data-cy="chart-expanded"] .apexcharts-series').should('have.length', 2);
  });

  it('shares its period with the card and closes back onto it', () => {
    openExpandedView();
    cy.get('[data-cy="chart-expanded"]')
      .find(`button[aria-label="${Cypress.env('i18n').dashboard.boxes.chart.previousPeriod}"]`)
      .click();
    cy.wait('@getStates')
      .its('request.url')
      .should('include', 'offset=1440');
    cy.get('[data-cy="sheet-close"]').click();
    cy.get('[data-cy="chart-expanded"]').should('not.exist');
    // the keyboard is back on the button that opened the view
    cy.focused().should('have.attr', 'data-cy', 'chart-expand');
    // the card is on the period picked in the view: its "back to now" pill shows
    cy.get(`button[aria-label="${Cypress.env('i18n').dashboard.boxes.chart.backToNow}"]`).should('be.visible');
  });

  it('picks a period from the menu with the keyboard', () => {
    const labels = Cypress.env('i18n').dashboard.boxes.chart;
    openExpandedView();
    cy.get('[data-cy="chart-expanded"]')
      .contains('button', labels.lastDay)
      .click();
    // the rows of the menu are buttons: they take the focus and answer Enter
    cy.get('[data-cy="chart-expanded"]')
      .contains('button', labels.lastSevenDays)
      .focus();
    cy.focused().type('{enter}');
    cy.wait('@getStates')
      .its('request.url')
      .should('include', 'interval=10080');
    cy.get('[data-cy="chart-expanded"]')
      .contains('button', labels.lastSevenDays)
      .should('be.visible');
  });

  it('closes the period menu alone on Escape, then the view', () => {
    const labels = Cypress.env('i18n').dashboard.boxes.chart;
    openExpandedView();
    cy.get('[data-cy="chart-expanded"]')
      .contains('button', labels.lastDay)
      .as('periodButton');
    cy.get('@periodButton').should('have.attr', 'aria-expanded', 'false');
    cy.get('@periodButton').click();
    cy.get('@periodButton').should('have.attr', 'aria-expanded', 'true');
    cy.get('body').type('{esc}');
    cy.get('@periodButton').should('have.attr', 'aria-expanded', 'false');
    cy.get('[data-cy="chart-expanded"]').should('be.visible');
    cy.get('body').type('{esc}');
    cy.get('[data-cy="chart-expanded"]').should('not.exist');
  });

  it('zooms on a selection: the statistics follow the range, and the pill resets it', () => {
    openExpandedView();
    cy.get('[data-cy="chart-expanded-reset-zoom"]').should('not.exist');
    // a selection over the second half of the period
    dragOnChart(0.6, 0.9);
    cy.get('[data-cy="chart-expanded-reset-zoom"]').should('be.visible');
    // the climb of the first series is cut at both ends: its minimum went up, its last value down
    statsOfRow(0).should(stats => {
      expect(Number(stats[0])).to.be.greaterThan(10);
      expect(Number(stats[3])).to.be.lessThan(34);
    });
    // the peak of the second series (the middle of the period) is out of the range
    statsOfRow(1).should('deep.equal', ['5', '5.0', '5', '5']);
    cy.get('[data-cy="chart-expanded-reset-zoom"]').click();
    cy.get('[data-cy="chart-expanded-reset-zoom"]').should('not.exist');
    statsOfRow(0).should('deep.equal', ['10', '22.0', '34', '34']);
  });

  it('never zooms closer than a few points: a tiny selection is widened', () => {
    openExpandedView();
    // a few minutes of a period with one point an hour
    dragOnChart(0.5, 0.515);
    cy.get('[data-cy="chart-expanded-reset-zoom"]').should('be.visible');
    // the range holds points: the table still has something to say
    statsOfRow(0).should(stats => {
      expect(stats[0]).to.not.equal('–');
      expect(Number(stats[2])).to.be.greaterThan(Number(stats[0]));
    });
  });

  it('widens a zoom to where the points are when they are not evenly spaced', () => {
    // a sensor that spoke five times in four minutes, then once twenty hours later
    const times = [0, 1 / 60, 2 / 60, 3 / 60, 4 / 60, 20];
    cy.intercept('GET', STATES_URL, request =>
      request.reply([
        buildFeature('Living room', times, index => 10 + index),
        buildFeature('Bedroom', times, index => 20 + index)
      ])
    ).as('getStates');
    openExpandedView();
    // a selection in the gap: no point for hours around it
    dragOnChart(0.45, 0.55);
    cy.get('[data-cy="chart-expanded-reset-zoom"]').should('be.visible');
    // the range reached back to the points: the table has values
    statsOfRow(0).should(stats => {
      expect(stats[0]).to.not.equal('–');
      expect(Number(stats[2])).to.be.greaterThan(Number(stats[0]));
    });
  });

  it('fits a zoom on the series shown, not on a hidden one', () => {
    // a point an hour, and a point every six hours
    cy.intercept('GET', STATES_URL, request =>
      request.reply([
        buildFeature('Living room', EVERY_HOUR, index => 10 + index),
        buildFeature('Bedroom', [0, 6, 12, 18, 24], index => 20 + index)
      ])
    ).as('getStates');
    openExpandedView();
    cy.get('[data-cy="chart-expanded-stats"] tbody tr')
      .eq(0)
      .click();
    cy.get('[data-cy="chart-expanded"] .apexcharts-series').should('have.length', 1);
    // a short selection between two points of the series left
    dragOnChart(0.1, 0.15);
    cy.get('[data-cy="chart-expanded-reset-zoom"]').should('be.visible');
    statsOfRow(1).should(stats => {
      expect(stats[0]).to.not.equal('–');
      expect(Number(stats[2])).to.be.greaterThan(Number(stats[0]));
    });
  });

  it('gives the headline to the next series when the units differ and the first one is hidden', () => {
    const units = Cypress.env('i18n').deviceFeatureUnitShort;
    // a temperature and a CO2: two units, nothing to average
    cy.intercept('GET', STATES_URL, request => {
      const states = buildStates();
      states[1].deviceFeature.unit = 'ppm';
      request.reply(states);
    }).as('getStates');
    openExpandedView();
    cy.get('[data-cy="chart-expanded"] .h1')
      .should('contain', '34')
      .and('contain', units.celsius);
    cy.get('[data-cy="chart-expanded-stats"] tbody tr')
      .eq(0)
      .click();
    cy.get('[data-cy="chart-expanded"] .h1')
      .should('contain', '5')
      .and('contain', units.ppm);
  });

  it('opens as a sheet on a phone, and Escape closes it', () => {
    cy.viewport(390, 844);
    openExpandedView();
    // retried until the sheet is done sliding in
    cy.get('[data-cy="chart-expanded"]').should($sheet => {
      const rect = $sheet[0].getBoundingClientRect();
      // edge to edge, anchored at the bottom of the screen
      expect(rect.width).to.equal(390);
      expect(Math.round(rect.bottom)).to.equal(844);
    });
    cy.get('[data-cy="chart-expanded-stats"] tbody tr').should('have.length', 2);
    cy.get('body').type('{esc}');
    cy.get('[data-cy="chart-expanded"]').should('not.exist');
  });
});

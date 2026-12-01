// The legend of the calendar page and the card of an event. The calendars,
// their events, the household and the integrations are stubbed, everything
// else is the real app.
const FAMILY_ID = 'a1b2c3d4-0000-4000-8000-000000000011';
const PEPPER_CALENDAR_ID = 'a1b2c3d4-0000-4000-8000-000000000012';
const PEPPER_USER_ID = 'a1b2c3d4-0000-4000-8000-000000000099';
const LEGEND = '[data-cy=calendar-legend]';
const HALF_AN_HOUR = 30 * 60 * 1000;

const legendCalendar = name => cy.contains('[data-cy=calendar-legend-calendar]', name);

describe('Calendar - legend and event card', () => {
  beforeEach(() => {
    cy.login();
    // the hidden calendars and the view are remembered in the browser:
    // start from none, in the default view
    cy.clearLocalStorage('calendar_hidden_calendars');
    cy.clearLocalStorage('calendar_last_view');
    cy.then(() => {
      const me = JSON.parse(window.localStorage.getItem('user'));
      const now = Date.now();
      cy.intercept('GET', '**/api/v1/calendar', [
        {
          id: FAMILY_ID,
          name: 'Family',
          selector: 'family',
          color: '#5f6ac4',
          user_id: me.id,
          shared: true,
          type: 'CALDAV'
        },
        {
          id: PEPPER_CALENDAR_ID,
          name: 'Personal',
          selector: 'personal',
          color: '#d6336c',
          user_id: PEPPER_USER_ID,
          shared: true,
          type: 'CALDAV'
        }
      ]).as('getCalendars');
      // both around now, so the week view shows them whatever the day
      cy.intercept('GET', '**/api/v1/calendar/event*', [
        {
          id: 'a1b2c3d4-0000-4000-8000-000000000021',
          name: 'Dentist',
          calendar_id: FAMILY_ID,
          start: new Date(now - HALF_AN_HOUR).toISOString(),
          end: new Date(now + HALF_AN_HOUR).toISOString(),
          full_day: false,
          location: 'Main street'
        },
        {
          id: 'a1b2c3d4-0000-4000-8000-000000000022',
          name: 'Board meeting',
          calendar_id: PEPPER_CALENDAR_ID,
          start: new Date(now - HALF_AN_HOUR).toISOString(),
          end: new Date(now + HALF_AN_HOUR).toISOString(),
          full_day: false
        }
      ]).as('getEvents');
      cy.intercept({ method: 'GET', pathname: '/api/v1/user' }, [
        { id: me.id, firstname: me.firstname, selector: me.selector },
        { id: PEPPER_USER_ID, firstname: 'Pepper', selector: 'pepper' }
      ]).as('getUsers');
      cy.intercept('GET', '**/api/v1/external_integration', []);
    });
    cy.visit('/dashboard/calendar');
    cy.wait(['@getCalendars', '@getEvents']);
  });

  it('groups the calendars by owner and hides one until shown again', () => {
    // the first names only, not the emails of the household
    cy.wait('@getUsers')
      .its('request.url')
      .then(url => expect(new URL(url).searchParams.get('fields')).to.eq('id,firstname,selector'));
    cy.get(LEGEND)
      .i18n('calendar.legend.me')
      .should('contain', 'Pepper');
    cy.contains('.rbc-event', 'Board meeting').should('exist');

    legendCalendar('Personal')
      .find('[data-cy=calendar-legend-toggle]')
      .click()
      .should('have.attr', 'aria-pressed', 'false');
    cy.contains('.rbc-event', 'Board meeting').should('not.exist');
    cy.contains('.rbc-event', 'Dentist').should('exist');

    // remembered in this browser
    cy.reload();
    cy.contains('.rbc-event', 'Dentist').should('exist');
    cy.contains('.rbc-event', 'Board meeting').should('not.exist');

    cy.get('[data-cy=calendar-legend-show-all]').click();
    cy.contains('.rbc-event', 'Board meeting').should('exist');
    cy.get('[data-cy=calendar-legend-show-all]').should('not.exist');
  });

  it('shows one calendar alone, then all of them again', () => {
    legendCalendar('Family')
      .find('[data-cy=calendar-legend-only]')
      .click();
    cy.contains('.rbc-event', 'Board meeting').should('not.exist');
    cy.contains('.rbc-event', 'Dentist').should('exist');

    // the only calendar shown: the same button brings the others back
    legendCalendar('Family')
      .find('[data-cy=calendar-legend-only]')
      .click();
    cy.contains('.rbc-event', 'Board meeting').should('exist');
  });

  it('shows the card of the event under the pointer', () => {
    cy.contains('.rbc-event', 'Dentist').trigger('mouseover');
    cy.get('[data-cy=calendar-event-details]')
      .should('contain', 'Dentist')
      .and('contain', 'Family')
      .and('contain', 'CalDAV')
      .and('contain', 'Main street')
      .i18n('calendar.legend.me');

    cy.contains('.rbc-event', 'Board meeting').trigger('mouseover');
    cy.get('[data-cy=calendar-event-details]')
      .should('contain', 'Board meeting')
      .and('contain', 'Pepper');

    // off the events, the card goes
    cy.get('.rbc-toolbar-label').trigger('mouseover');
    cy.get('[data-cy=calendar-event-details]').should('not.exist');

    // the agenda too, where the browser tooltip is gone as well
    cy.contains('.rbc-toolbar button', Cypress.env('i18n').calendar.agenda).click();
    cy.contains('.rbc-agenda-event-cell', 'Dentist').trigger('mouseover');
    cy.get('[data-cy=calendar-event-details]').should('contain', 'Main street');
  });
});

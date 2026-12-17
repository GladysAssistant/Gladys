// The agenda view of Gladys, which replaces react-big-calendar's table. The
// calendars and their events are stubbed, everything else is the real app.
const FAMILY_ID = 'a1b2c3d4-0000-4000-8000-000000000031';
const HOLIDAYS_ID = 'a1b2c3d4-0000-4000-8000-000000000032';
const PEPPER_CALENDAR_ID = 'a1b2c3d4-0000-4000-8000-000000000033';
const PEPPER_USER_ID = 'a1b2c3d4-0000-4000-8000-000000000099';
const HOUR = 60 * 60 * 1000;
const HALF_AN_HOUR = 30 * 60 * 1000;
const AGENDA = '[data-cy=calendar-agenda]';

// the local midnight `days` days from today
const midnightIn = days => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return date;
};

describe('Calendar - agenda view', () => {
  beforeEach(() => {
    cy.login();
    cy.then(() => {
      const me = JSON.parse(window.localStorage.getItem('user'));
      const now = Date.now();
      cy.intercept('GET', '**/api/v1/calendar', [
        { id: FAMILY_ID, name: 'Family', selector: 'family', color: '#5f6ac4', user_id: me.id, shared: true },
        { id: HOLIDAYS_ID, name: 'Holidays', selector: 'holidays', color: '#64a6e0', user_id: me.id, shared: true }
      ]).as('getCalendars');
      cy.intercept('GET', '**/api/v1/calendar/event*', [
        {
          id: 'a1b2c3d4-0000-4000-8000-000000000041',
          name: 'Dentist',
          calendar_id: FAMILY_ID,
          start: new Date(now - HALF_AN_HOUR).toISOString(),
          end: new Date(now + HALF_AN_HOUR).toISOString(),
          full_day: false,
          location: 'Main street'
        },
        {
          id: 'a1b2c3d4-0000-4000-8000-000000000042',
          name: 'School holidays',
          calendar_id: HOLIDAYS_ID,
          start: midnightIn(2).toISOString(),
          end: midnightIn(5).toISOString(),
          full_day: true
        },
        {
          id: 'a1b2c3d4-0000-4000-8000-000000000043',
          name: 'Swimming pool',
          calendar_id: FAMILY_ID,
          start: new Date(midnightIn(3).getTime() + 18 * 60 * 60 * 1000).toISOString(),
          end: new Date(midnightIn(3).getTime() + 19 * 60 * 60 * 1000).toISOString(),
          full_day: false
        }
      ]).as('getEvents');
      cy.intercept({ method: 'GET', pathname: '/api/v1/user' }, [
        { id: me.id, firstname: me.firstname, selector: me.selector }
      ]);
      cy.intercept('GET', '**/api/v1/external_integration', []);
    });
    cy.visit('/dashboard/calendar');
    cy.wait(['@getCalendars', '@getEvents']);
    cy.contains('.rbc-toolbar button', Cypress.env('i18n').calendar.agenda).click();
  });

  it('lists the coming days with their events and how each one stands', () => {
    // the whole of today, its events already over included
    cy.wait('@getEvents')
      .its('request.url')
      .then(url => expect(new Date(new URL(url).searchParams.get('from')).getTime()).to.eq(midnightIn(0).getTime()));
    cy.get(AGENDA).i18n('calendar.today');
    // the date once, in big: the month under the day, not the date again
    cy.get('[data-cy=calendar-agenda-day-date]')
      .first()
      .should('not.be.empty')
      .and('not.contain', String(new Date().getDate()));
    // its color says the calendar: not its name
    cy.contains('[data-cy=calendar-agenda-event]', 'Dentist')
      .should('not.contain', 'Family')
      .and('contain', 'Main street')
      .i18n('calendar.agendaView.inProgress');

    // a multi-day event shows once, with its length, then as a reminder
    cy.get('[data-cy=calendar-agenda-event]').should('have.length', 3);
    cy.contains('[data-cy=calendar-agenda-event]', 'School holidays')
      .i18n('calendar.agendaView.allDay')
      .should('contain', Cypress.env('i18n').calendar.eventDetails.dayCount.other.replace('{{count}}', 3));
    cy.contains('[data-cy=calendar-agenda-event]', 'Swimming pool')
      .parents('section')
      .should('contain', 'School holidays');

    // its last day, with nothing else, is not an empty day: it says which
    // day of it this is
    const dayOf = (day, total) =>
      Cypress.env('i18n')
        .calendar.agendaView.dayOf.replace('{{day}}', day)
        .replace('{{total}}', total);
    cy.get('[data-cy=calendar-agenda-ongoing]')
      .should('have.length', 2)
      .last()
      .should('contain', 'School holidays')
      .and('contain', dayOf(3, 3));
    cy.get('[data-cy=calendar-agenda-nothing]').should('not.contain', 'School holidays');
  });

  it('opens on the agenda on a phone without a remembered view, on the week elsewhere', () => {
    // the agenda chosen in beforeEach is remembered: forget it
    cy.clearLocalStorage('calendar_last_view');
    cy.viewport(375, 812);
    cy.visit('/dashboard/calendar');
    cy.get(AGENDA).should('exist');

    // a view chosen on the phone is remembered, as everywhere
    cy.contains('.rbc-toolbar button', Cypress.env('i18n').calendar.week).click();
    cy.reload();
    cy.get('.rbc-time-view').should('exist');
    cy.get(AGENDA).should('not.exist');

    cy.clearLocalStorage('calendar_last_view');
    cy.viewport(1280, 800);
    cy.visit('/dashboard/calendar');
    cy.get('.rbc-time-view').should('exist');
    cy.get(AGENDA).should('not.exist');
  });

  it('moves by the length of the agenda', () => {
    cy.contains('.rbc-toolbar button', Cypress.env('i18n').calendar.next).click();
    cy.get('[data-cy=calendar-agenda-event]').should('not.exist');
    cy.get('.rbc-calendar').i18n('calendar.noEventsInRange');
  });

  it('keeps a row short: the owner of another member only, one line of location, no description', () => {
    cy.then(() => {
      const me = JSON.parse(window.localStorage.getItem('user'));
      cy.intercept('GET', '**/api/v1/calendar', [
        { id: FAMILY_ID, name: 'Family', selector: 'family', color: '#5f6ac4', user_id: me.id, shared: true },
        {
          id: PEPPER_CALENDAR_ID,
          name: 'Personal',
          selector: 'personal',
          color: '#d6336c',
          user_id: PEPPER_USER_ID,
          shared: true
        }
      ]).as('getTwoOwners');
      cy.intercept('GET', '**/api/v1/calendar/event*', [
        {
          id: 'a1b2c3d4-0000-4000-8000-000000000044',
          name: 'Board meeting',
          calendar_id: PEPPER_CALENDAR_ID,
          start: new Date(midnightIn(1).getTime() + 10 * HOUR).toISOString(),
          end: new Date(midnightIn(1).getTime() + 11 * HOUR).toISOString(),
          full_day: false,
          location: '200 Park Avenue, Stark Tower, 93rd floor, conference room B, New York, NY 10166, United States',
          description: 'Quarterly results\nBudget 2027\nHiring plan\nAnything else'
        },
        {
          id: 'a1b2c3d4-0000-4000-8000-000000000045',
          name: 'Piano lesson',
          calendar_id: FAMILY_ID,
          start: new Date(midnightIn(1).getTime() + 17 * HOUR).toISOString(),
          end: new Date(midnightIn(1).getTime() + 18 * HOUR).toISOString(),
          full_day: false
        }
      ]).as('getLongEvents');
      cy.intercept({ method: 'GET', pathname: '/api/v1/user' }, [
        { id: me.id, firstname: me.firstname, selector: me.selector },
        { id: PEPPER_USER_ID, firstname: 'Pepper', selector: 'pepper' }
      ]);
    });
    cy.viewport(375, 812);
    cy.visit('/dashboard/calendar', {
      onBeforeLoad: win => win.localStorage.setItem('calendar_last_view', 'agenda')
    });
    cy.wait(['@getTwoOwners', '@getLongEvents']);

    // no calendar name (its color says it), no name on the user's own
    // calendar, the first name on another member's
    cy.contains('[data-cy=calendar-agenda-event]', 'Piano lesson')
      .should('not.contain', 'Family')
      .find('[data-cy=calendar-agenda-meta]')
      .should('not.exist');
    cy.contains('[data-cy=calendar-agenda-event]', 'Board meeting')
      .should('not.contain', 'Personal')
      .find('[data-cy=calendar-agenda-owner]')
      .should('have.text', 'Pepper');

    // the description is the card's, a long location takes one line
    cy.contains('[data-cy=calendar-agenda-event]', 'Board meeting').should('not.contain', 'Quarterly results');
    cy.contains('[data-cy=calendar-agenda-event]', 'Board meeting')
      .find('[data-cy=calendar-agenda-location]')
      .then($element => {
        const element = $element[0];
        const lineHeight = parseFloat(element.ownerDocument.defaultView.getComputedStyle(element).lineHeight);
        expect(element.getBoundingClientRect().height).to.be.below(lineHeight * 1.5);
      });
  });
});

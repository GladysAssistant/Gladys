// The agenda view of Gladys, which replaces react-big-calendar's table. The
// calendars and their events are stubbed, everything else is the real app.
const FAMILY_ID = 'a1b2c3d4-0000-4000-8000-000000000031';
const HOLIDAYS_ID = 'a1b2c3d4-0000-4000-8000-000000000032';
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
    cy.get(AGENDA).i18n('calendar.today');
    cy.contains('[data-cy=calendar-agenda-event]', 'Dentist')
      .should('contain', 'Family')
      .and('contain', 'Main street')
      .i18n('calendar.dayView.inProgress');

    // a multi-day event shows once, with its length, then as a reminder
    cy.get('[data-cy=calendar-agenda-event]').should('have.length', 3);
    cy.contains('[data-cy=calendar-agenda-event]', 'School holidays')
      .i18n('calendar.agendaView.allDay')
      .should('contain', Cypress.env('i18n').calendar.eventDetails.dayCount.other.replace('{{count}}', 3));
    cy.contains('[data-cy=calendar-agenda-event]', 'Swimming pool')
      .parents('section')
      .should('contain', 'School holidays');

    // its last day, empty, names it; the empty days after it do not
    cy.contains('[data-cy=calendar-agenda-nothing]', 'School holidays').should('exist');
    cy.get('[data-cy=calendar-agenda-nothing]')
      .last()
      .should('not.contain', 'School holidays');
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
});

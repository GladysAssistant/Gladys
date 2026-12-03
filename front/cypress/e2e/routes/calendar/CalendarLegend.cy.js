// The legend of the calendar page and the card of an event. The calendars,
// their events, the household and the integrations are stubbed, everything
// else is the real app.
const FAMILY_ID = 'a1b2c3d4-0000-4000-8000-000000000011';
const PEPPER_CALENDAR_ID = 'a1b2c3d4-0000-4000-8000-000000000012';
const PEPPER_USER_ID = 'a1b2c3d4-0000-4000-8000-000000000099';
const BINS_ID = 'a1b2c3d4-0000-4000-8000-000000000013';
const WASTE_INTEGRATION_ID = 'a1b2c3d4-0000-4000-8000-000000000031';
const HOLIDAYS_ID = 'a1b2c3d4-0000-4000-8000-000000000014';
const CALDAV_INTEGRATION_ID = 'a1b2c3d4-0000-4000-8000-000000000032';
const LEGEND = '[data-cy=calendar-legend]';
const HALF_AN_HOUR = 30 * 60 * 1000;

const legendCalendar = name => cy.contains('[data-cy=calendar-legend-calendar]', name);

// an hour of today, whatever the time of the run
const todayAt = hour => {
  const today = new Date();
  return new Date(today.getFullYear(), today.getMonth(), today.getDate(), hour).toISOString();
};

describe('Calendar - legend and event card', () => {
  beforeEach(() => {
    cy.login();
    // the hidden calendars and the view are remembered in the browser:
    // start from none, in the default view
    cy.clearLocalStorage('calendar_hidden_calendars');
    cy.clearLocalStorage('calendar_last_view');
    cy.clearLocalStorage('calendar_legend_collapsed');
    cy.clearLocalStorage('calendar_day_columns');
    cy.then(() => {
      const me = JSON.parse(window.localStorage.getItem('user'));
      const now = Date.now();
      // in progress, around now but within today: near midnight an event
      // running into the next day would show in the all-day row
      const today = new Date(now);
      const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
      const endOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).getTime() - 1000;
      const start = new Date(Math.max(now - HALF_AN_HOUR, startOfToday)).toISOString();
      const end = new Date(Math.min(now + HALF_AN_HOUR, endOfToday)).toISOString();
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
        },
        {
          id: BINS_ID,
          name: 'Bins',
          selector: 'bins',
          color: '#2f9e44',
          user_id: me.id,
          shared: false,
          type: 'EXTERNAL',
          service_id: WASTE_INTEGRATION_ID
        },
        {
          id: HOLIDAYS_ID,
          name: 'Holidays',
          selector: 'holidays',
          color: '#64a6e0',
          user_id: me.id,
          shared: false,
          type: 'EXTERNAL',
          service_id: CALDAV_INTEGRATION_ID
        }
      ]).as('getCalendars');
      // both around now, so the week view shows them whatever the day
      cy.intercept('GET', '**/api/v1/calendar/event*', [
        {
          id: 'a1b2c3d4-0000-4000-8000-000000000021',
          name: 'Dentist',
          calendar_id: FAMILY_ID,
          start,
          end,
          full_day: false,
          location: 'Main street'
        },
        {
          id: 'a1b2c3d4-0000-4000-8000-000000000022',
          name: 'Board meeting',
          calendar_id: PEPPER_CALENDAR_ID,
          start,
          end,
          full_day: false
        }
      ]).as('getEvents');
      cy.intercept({ method: 'GET', pathname: '/api/v1/user' }, [
        { id: me.id, firstname: me.firstname, selector: me.selector },
        { id: PEPPER_USER_ID, firstname: 'Pepper', selector: 'pepper' }
      ]).as('getUsers');
      cy.intercept('GET', '**/api/v1/external_integration', [
        {
          id: WASTE_INTEGRATION_ID,
          name: 'waste-collection',
          manifest: { name: 'Waste Collection', type: 'calendar' }
        },
        // an integration named after the protocol: no more telling than "CalDAV"
        { id: CALDAV_INTEGRATION_ID, name: 'caldav', manifest: { name: 'CalDAV', type: 'calendar' } }
      ]);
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
    // where a calendar comes from: the external integration only, not
    // "CalDAV", even as the name of an integration
    legendCalendar('Bins').should('contain', 'Waste Collection');
    legendCalendar('Holidays').should('exist');
    cy.get(LEGEND).should('not.contain', 'CalDAV');
    // the user's own calendar shared with the household: an icon
    legendCalendar('Family')
      .find('[data-cy=calendar-legend-shared]')
      .should('have.attr', 'aria-label', Cypress.env('i18n').calendar.legend.shared);
    legendCalendar('Bins')
      .find('[data-cy=calendar-legend-shared]')
      .should('not.exist');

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

  it('keeps one calendar alone on a double-click or a long press, then shows all of them again', () => {
    // one action for the double-click: its first click hides nothing on the
    // way (the page's timers only: its clock keeps the time of the events)
    cy.clock(Date.now(), ['setTimeout', 'clearTimeout']);
    legendCalendar('Family')
      .find('[data-cy=calendar-legend-toggle]')
      .dblclick();
    cy.get('[data-cy=calendar-legend-hidden-count]').should(
      'have.text',
      Cypress.env('i18n').calendar.legend.hiddenCount.other.replace('{{count}}', 3)
    );
    cy.tick(300);
    cy.get('[data-cy=calendar-legend-hidden-count]').should(
      'have.text',
      Cypress.env('i18n').calendar.legend.hiddenCount.other.replace('{{count}}', 3)
    );
    cy.clock().then(clock => clock.restore());
    cy.contains('.rbc-event', 'Board meeting').should('not.exist');
    cy.contains('.rbc-event', 'Dentist').should('exist');
    legendCalendar('Family')
      .find('[data-cy=calendar-legend-toggle]')
      .should('have.attr', 'aria-pressed', 'true');

    // the only calendar shown: the same gesture brings the others back
    legendCalendar('Family')
      .find('[data-cy=calendar-legend-toggle]')
      .dblclick();
    cy.contains('.rbc-event', 'Board meeting').should('exist');
    cy.contains('.rbc-event', 'Dentist').should('exist');

    // a long press on a touch screen, and the click that ends it (the timers
    // of the page only: its clock keeps the time of the events)
    cy.clock(Date.now(), ['setTimeout', 'clearTimeout']);
    legendCalendar('Personal')
      .find('[data-cy=calendar-legend-toggle]')
      .trigger('pointerdown', { pointerType: 'touch' });
    cy.tick(600);
    cy.clock().then(clock => clock.restore());
    legendCalendar('Personal')
      .find('[data-cy=calendar-legend-toggle]')
      .trigger('pointerup', { pointerType: 'touch' })
      .trigger('click', { detail: 1 });
    cy.contains('.rbc-event', 'Dentist').should('not.exist');
    cy.contains('.rbc-event', 'Board meeting').should('exist');

    // the keyboard has a button for it, out of sight until focused
    legendCalendar('Personal')
      .find('[data-cy=calendar-legend-only]')
      .should('have.text', Cypress.env('i18n').calendar.legend.showAll)
      .click({ force: true });
    cy.contains('.rbc-event', 'Dentist').should('exist');
  });

  it('folds the legend down to its colors, which still hide a calendar, and remembers it', () => {
    cy.get('[data-cy=calendar-legend-collapse]')
      .should('have.attr', 'aria-expanded', 'true')
      .click();
    cy.get('[data-cy=calendar-legend-collapse]').should('have.attr', 'aria-expanded', 'false');
    cy.get(LEGEND)
      .contains('span', 'Personal')
      .should('not.be.visible');
    cy.get(LEGEND)
      .find('[data-cy=calendar-legend-toggle][title=Personal]')
      .click();
    cy.contains('.rbc-event', 'Board meeting').should('not.exist');

    cy.reload();
    cy.get('[data-cy=calendar-legend-collapse]').should('have.attr', 'aria-expanded', 'false');
    cy.get('[data-cy=calendar-legend-collapse]').click();
    cy.get(LEGEND)
      .contains('span', 'Personal')
      .should('be.visible');
  });

  it('shows the card of the event under the pointer', () => {
    cy.contains('.rbc-event', 'Dentist').trigger('mouseover');
    cy.get('[data-cy=calendar-event-details]')
      .should('contain', 'Dentist')
      .and('contain', 'Main street');
    // the user's own calendar: no name, and no "CalDAV"
    cy.get('[data-cy=calendar-event-details-calendar]').should('have.text', 'Family');

    // another member's calendar: their first name
    cy.contains('.rbc-event', 'Board meeting').trigger('mouseover');
    cy.get('[data-cy=calendar-event-details]').should('contain', 'Board meeting');
    cy.get('[data-cy=calendar-event-details-calendar]').should('have.text', 'Personal · Pepper');

    // off the events, the card goes
    cy.get('.rbc-toolbar-label').trigger('mouseover');
    cy.get('[data-cy=calendar-event-details]').should('not.exist');

    // the agenda too, where the browser tooltip is gone as well
    cy.contains('.rbc-toolbar button', Cypress.env('i18n').calendar.agenda).click();
    cy.contains('.rbc-agenda-event-cell', 'Dentist').trigger('mouseover');
    cy.get('[data-cy=calendar-event-details]').should('contain', 'Main street');
  });

  it('says in the day view where each event takes place and whose it is, or gives each calendar a column', () => {
    cy.contains('.rbc-toolbar button', Cypress.env('i18n').calendar.day).click();
    cy.contains('.rbc-event', 'Dentist')
      .should('contain', 'Main street')
      .i18n('calendar.dayView.inProgress');
    // the color says the calendar: no name of it, nor of the user on their
    // own; the first name of another member on theirs
    cy.contains('.rbc-event', 'Dentist').should('not.contain', 'Family');
    cy.contains('.rbc-event', 'Dentist')
      .find('[data-cy=calendar-day-event-owner]')
      .should('not.exist');
    cy.contains('.rbc-event', 'Board meeting').should('not.contain', 'Personal');
    cy.contains('.rbc-event', 'Board meeting')
      .find('[data-cy=calendar-day-event-owner]')
      .should('contain', 'Pepper');
    cy.get('.rbc-row-resource').should('not.exist');

    cy.get('[data-cy=calendar-legend-day-columns]').click();
    cy.get('.rbc-row-resource')
      .should('have.length', 2)
      .and('contain', 'Family')
      .and('contain', 'Personal · Pepper');
    // the column says whose calendar it is: the event no longer repeats it
    cy.contains('.rbc-event', 'Board meeting')
      .find('[data-cy=calendar-day-event-owner]')
      .should('not.exist');

    // remembered, and only offered in the day view
    cy.reload();
    cy.get('.rbc-row-resource').should('have.length', 2);
    cy.contains('.rbc-toolbar button', Cypress.env('i18n').calendar.week).click();
    cy.get('[data-cy=calendar-legend-day-columns]').should('not.exist');
    cy.get('.rbc-row-resource').should('not.exist');
  });

  it('shows the location and the description of an invitation as text to read', () => {
    // as Google and Teams write them: a meeting link, HTML, a separator line
    cy.intercept('GET', '**/api/v1/calendar/event*', [
      {
        id: 'a1b2c3d4-0000-4000-8000-000000000024',
        name: 'Weekly sync',
        calendar_id: FAMILY_ID,
        start: todayAt(9),
        end: todayAt(10),
        full_day: false,
        location: 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_NjQ2ZTFhYjMtZDk4Ny00YzBi%40thread.v2/0',
        description:
          '<b>Agenda</b><br>1. Mock-ups<br>Join: <a href="https://meet.google.com/abc-defg-hij">https://meet.google.com/abc-defg-hij</a>.<br>-::~:~::~:~:~:~:~:~:~::-<br>Q&amp;A'
      }
    ]).as('getInvitation');
    cy.visit('/dashboard/calendar', {
      onBeforeLoad: win => win.localStorage.setItem('calendar_last_view', 'week')
    });
    cy.wait('@getInvitation');
    cy.contains('.rbc-event', 'Weekly sync').trigger('mouseover');
    cy.get('[data-cy=calendar-event-details]')
      .should('contain', 'teams.microsoft.com')
      .and('contain', 'Agenda')
      .and('contain', 'Join: meet.google.com.')
      .and('contain', 'Q&A')
      .and('not.contain', '<b>')
      .and('not.contain', 'https://')
      .and('not.contain', '::~');
  });

  it('keeps the card on a phone screen, centered, for an event running under the bottom', () => {
    // a long event of today
    cy.intercept('GET', '**/api/v1/calendar/event*', [
      {
        id: 'a1b2c3d4-0000-4000-8000-000000000023',
        name: 'Workshop',
        calendar_id: FAMILY_ID,
        start: todayAt(9),
        end: todayAt(15),
        full_day: false
      }
    ]).as('getLongEvent');
    cy.viewport(375, 560);
    cy.visit('/dashboard/calendar', {
      onBeforeLoad: win => win.localStorage.setItem('calendar_last_view', 'week')
    });
    cy.wait('@getLongEvent');
    // the row of chips says its gestures too, under it
    cy.get('[data-cy=calendar-legend-footer]').should('be.visible');
    // the hours scroll until the event shows only its top above the bottom
    // of the screen (or of the hours)
    cy.contains('.rbc-time-content .rbc-event', 'Workshop').then($event => {
      const event = $event[0];
      const content = event.closest('.rbc-time-content');
      const bottom = Math.min(content.getBoundingClientRect().bottom, event.ownerDocument.defaultView.innerHeight);
      const scroll = Math.round(event.getBoundingClientRect().top - (bottom - 20));
      // a scroll closes the card: the tap comes once this one is over
      return new Cypress.Promise(resolve => {
        if (scroll === 0) {
          resolve();
          return;
        }
        content.addEventListener('scroll', () => resolve(), { once: true });
        content.scrollTop += scroll;
      });
    });
    // a tap: the pointer, then the focus, which does not scroll
    cy.contains('.rbc-event', 'Workshop').trigger('mouseover', 'top', { scrollBehavior: false, force: true });
    cy.contains('.rbc-event', 'Workshop').then($event => $event[0].focus({ preventScroll: true }));
    cy.get('[data-cy=calendar-event-details]')
      .should('contain', 'Workshop')
      .then($card => {
        const card = $card[0].getBoundingClientRect();
        cy.window().then(win => {
          // the area the card is placed in, the visual viewport: without the
          // scrollbar of the page, which takes 15px on Linux (none on macOS
          // or a phone)
          const area = win.visualViewport || {
            offsetLeft: 0,
            offsetTop: 0,
            width: win.innerWidth,
            height: win.innerHeight
          };
          const left = card.left - area.offsetLeft;
          const right = area.offsetLeft + area.width - card.right;
          expect(card.top).to.be.at.least(area.offsetTop);
          expect(card.bottom).to.be.at.most(area.offsetTop + area.height);
          expect(Math.abs(left - right)).to.be.below(2);
        });
      });
  });
});

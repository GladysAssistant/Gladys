import { Component, cloneElement } from 'preact';
import { connect } from 'unistore/preact';
import { Text } from 'preact-i18n';
import cx from 'classnames';
import dayjs from 'dayjs';
import actions from '../../actions/calendar';
import { isBright } from '../../utils/color';
import withIntlAsProp from '../../utils/withIntlAsProp';
import { WEBSOCKET_MESSAGE_TYPES } from '../../../../server/utils/constants';
import { Calendar, dayjsLocalizer } from 'react-big-calendar';

import 'react-big-calendar/lib/css/react-big-calendar.css';
import style from './style.css';
import dashboardStyle from '../dashboard/style.css';
import NoCalendarConnected from './NoCalendarConnected';
import CalendarLegend from './CalendarLegend';
import EventDetails from './EventDetails';
import { CalendarEvent, MonthEvent, focusable } from './CalendarEvent';
import {
  getCalendarColor,
  getCalendarOwnerName,
  getLastDay,
  hasSeveralOwners,
  isCurrentEvent,
  isMultiDayEvent,
  isPastEvent
} from './utils';

const localizer = dayjsLocalizer(dayjs);

/**
 * The day/week views size their grid from `getTotalMin()`, which returns the
 * elapsed minutes between both ends of the day. On a DST day that is 1500 or
 * 1380 minutes instead of 1440, so the grid gets 25 rows in autumn and 23 in
 * spring. Event placement doesn't follow: it goes through `getDstOffset()`,
 * which already folds the shift away and keeps working on a 1440 minute scale
 * — a 2pm event landed at 1:26pm on the October change, 2:36pm on the March
 * one. Applying the same offset here puts the grid back on clock hours, so
 * both agree again.
 */
const getTotalMin = localizer.getTotalMin;
localizer.getTotalMin = (start, end) => getTotalMin(start, end) + localizer.getDstOffset(start, end);

// the calendars the user hid from the legend, remembered in this browser like
// the last view
const HIDDEN_CALENDARS_KEY = 'calendar_hidden_calendars';
// the day view in one column per calendar, remembered the same way
const DAY_COLUMNS_KEY = 'calendar_day_columns';
const TIME_GRID_VIEWS = ['week', 'work_week', 'day'];
const MINUTE = 60 * 1000;
// what shows an event in the views: the pills of the grids and the cells of
// react-big-calendar's agenda table
const EVENT_SELECTOR = '.rbc-event, .rbc-agenda-event-cell';
// the card describes the event the keyboard focus is on
const EVENT_DETAILS_ID = 'calendar-event-details';

// where a time falls in the grid of a day, in %: the grid keeps a 24 hour
// scale on DST days too (see getTotalMin above). The gutter's own slot
// metrics count from the first visible day, not from today.
const getDayPosition = date => ((date.getHours() * 60 + date.getMinutes()) / (24 * 60)) * 100;

/**
 * The head of a day column of the week view: "01 mar." like before on large
 * screens, the number above the day on phones, where seven columns leave the
 * one-line label cut to "01 m".
 */
const WeekHeader = ({ date, localizer }) => (
  <span role="columnheader" aria-sort="none">
    <span class={style.weekHeaderNumber}>{localizer.format(date, 'DD')}</span>{' '}
    <span class={style.weekHeaderDay}>{localizer.format(date, 'ddd')}</span>
  </span>
);

/**
 * The part of an event the user sees: its box cut by the containers that
 * clip it (the hours of the week and day views scroll, so do the columns of
 * the calendars on a phone). The card is placed next to that part, never next
 * to a part hidden below the screen.
 */
const getVisibleRect = element => {
  const rect = element.getBoundingClientRect();
  const visible = { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
  for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const { overflowX, overflowY } = window.getComputedStyle(parent);
    if (overflowX === 'visible' && overflowY === 'visible') {
      continue;
    }
    const box = parent.getBoundingClientRect();
    if (overflowY !== 'visible') {
      visible.top = Math.max(visible.top, box.top);
      visible.bottom = Math.min(visible.bottom, box.bottom);
    }
    if (overflowX !== 'visible') {
      visible.left = Math.max(visible.left, box.left);
      visible.right = Math.min(visible.right, box.right);
    }
  }
  return visible;
};

const readHiddenCalendars = () => {
  try {
    const hiddenCalendars = JSON.parse(localStorage.getItem(HIDDEN_CALENDARS_KEY));
    return Array.isArray(hiddenCalendars) ? hiddenCalendars : [];
  } catch (e) {
    return [];
  }
};

// the hidden calendars with this one shown again, or hidden
const toggled = (hiddenCalendars, calendarId) =>
  hiddenCalendars.includes(calendarId)
    ? hiddenCalendars.filter(oneId => oneId !== calendarId)
    : [...hiddenCalendars, calendarId];

class CalendarPage extends Component {
  constructor(props) {
    super(props);
    // also kept here, up to date at once: the clicks of a double-click come
    // before the render of the first one
    this.hiddenCalendars = readHiddenCalendars();
    this.state = {
      hiddenCalendars: this.hiddenCalendars,
      // past events fade and the current one is ringed: re-rendered every minute
      now: new Date(),
      view: localStorage.getItem('calendar_last_view') || 'week',
      // the date the views show, for the columns of the day view
      date: new Date(),
      dayColumns: localStorage.getItem(DAY_COLUMNS_KEY) === 'true',
      details: null
    };
    // stable references: react-big-calendar remounts what changes identity
    this.components = {
      event: CalendarEvent,
      month: { event: MonthEvent },
      week: { header: WeekHeader },
      day: { event: this.renderDayEvent },
      resourceHeader: this.renderResourceHeader,
      timeGutterWrapper: this.renderTimeGutter
    };
  }

  setHiddenCalendars = hiddenCalendars => {
    this.hiddenCalendars = hiddenCalendars;
    this.setState({ hiddenCalendars });
    try {
      localStorage.setItem(HIDDEN_CALENDARS_KEY, JSON.stringify(hiddenCalendars));
    } catch (e) {
      // private browsing: the choice lasts until the page is left
    }
  };

  toggleCalendar = calendarId => {
    this.setHiddenCalendars(toggled(this.hiddenCalendars, calendarId));
  };

  /**
   * The calendar alone, or all of them again when it already is. A
   * double-click first undoes the toggle of its first click.
   */
  isolateCalendar = (calendarId, undoToggle) => {
    const hiddenCalendars = undoToggle ? toggled(this.hiddenCalendars, calendarId) : this.hiddenCalendars;
    const others = (this.props.calendars || []).map(calendar => calendar.id).filter(id => id !== calendarId);
    const alone = !hiddenCalendars.includes(calendarId) && others.every(id => hiddenCalendars.includes(id));
    this.setHiddenCalendars(alone ? [] : others);
  };

  showAllCalendars = () => {
    this.setHiddenCalendars([]);
  };

  setDayColumns = dayColumns => {
    this.setState({ dayColumns });
    try {
      localStorage.setItem(DAY_COLUMNS_KEY, String(dayColumns));
    } catch (e) {
      // private browsing: the choice lasts until the page is left
    }
  };

  onNavigate = date => {
    this.setState({ date });
  };

  getCalendar = calendarId => (this.props.calendars || []).find(calendar => calendar.id === calendarId);

  // " · Me" or " · <first name>", when several members share calendars
  renderOwner = calendar => {
    if (!this.severalOwners) {
      return null;
    }
    const ownerName = getCalendarOwnerName(calendar, this.props.user, this.props.calendarUsers);
    if (ownerName === null) {
      return (
        <span>
          {' · '}
          <Text id="calendar.legend.me" />
        </span>
      );
    }
    return ownerName ? ` · ${ownerName}` : null;
  };

  /**
   * An event of the day view says where it comes from: its calendar and
   * whose it is (unless the columns already say it), where it takes place,
   * and that it is in progress. In the all-day row it stays on one line.
   */
  renderDayEvent = ({ event, title, continuesPrior }) => {
    const calendar = this.getCalendar(event.calendarId);
    const inColumns = Boolean(this.dayResources);
    if (event.allDay || isMultiDayEvent(event)) {
      return (
        <span data-event-id={event.id} tabIndex={focusable(continuesPrior)}>
          {title}
          {calendar && !inColumns && <span class={style.dayEventInline}> · {calendar.name}</span>}
        </span>
      );
    }
    return (
      <span class={style.dayEvent} data-event-id={event.id}>
        {/* the title first: a short event in progress keeps it in view */}
        <span class={style.dayEventHead}>
          <span class={style.dayEventTitle}>{title}</span>
          {isCurrentEvent(event, this.state.now) && (
            <span class={style.dayEventBadge}>
              <Text id="calendar.dayView.inProgress" />
            </span>
          )}
        </span>
        {calendar && !inColumns && (
          <span class={style.dayEventMeta}>
            {calendar.name}
            {this.renderOwner(calendar)}
          </span>
        )}
        {event.location && (
          <span class={style.dayEventMeta}>
            <i class="fe fe-map-pin" aria-hidden="true" /> {event.location}
          </span>
        )}
      </span>
    );
  };

  // the head of a column of the day view: the calendar, with its color and owner
  renderResourceHeader = ({ label, resource }) => (
    <span class={style.resourceHeader}>
      <span class={style.resourceDot} style={{ '--calendar-color': getCalendarColor(resource) }} aria-hidden="true" />
      <span>
        {label}
        <span class={style.resourceOwner}>{this.renderOwner(resource)}</span>
      </span>
    </span>
  );

  /**
   * The columns of the day view: the visible calendars with something that
   * day. Under two, a column per calendar says nothing more than one column.
   */
  getDayResources = (calendars, events) => {
    const { view, dayColumns, date } = this.state;
    if (view !== 'day' || !dayColumns) {
      return undefined;
    }
    const dayStart = dayjs(date)
      .startOf('day')
      .toDate();
    const dayEnd = dayjs(dayStart)
      .add(1, 'day')
      .toDate();
    // the events that cover that day, a point-in-time one included
    const dayEvents = events.filter(event => event.start < dayEnd && !getLastDay(event).isBefore(dayStart));
    // an event of a calendar absent from the list would have no column
    if (dayEvents.some(event => !calendars.some(calendar => calendar.id === event.calendarId))) {
      return undefined;
    }
    const resources = calendars.filter(calendar => dayEvents.some(event => event.calendarId === calendar.id));
    return resources.length > 1 ? resources : undefined;
  };

  /**
   * The time of "now" in the gutter of the week and day views, level with the
   * red line of today's column: the line alone is lost under the events.
   */
  renderTimeGutter = ({ children }) => {
    const { now, view } = this.state;
    const range = this.currentRange;
    if (!children || !TIME_GRID_VIEWS.includes(view) || !range || now < range.from || now >= range.to) {
      return children;
    }
    return cloneElement(
      children,
      {},
      children.props.children,
      <span class={style.nowLabel} style={{ top: `${getDayPosition(now)}%` }} aria-hidden="true">
        {dayjs(now).format('LT')}
      </span>
    );
  };

  // the card of the event under the pointer (a tap on touch screens)
  onCalendarMouseOver = e => {
    const eventElement = e.target && e.target.closest ? e.target.closest(EVENT_SELECTOR) : null;
    if (eventElement === this.hoveredEvent) {
      return;
    }
    this.hoveredEvent = eventElement;
    this.showDetails(eventElement, { x: e.clientX, y: e.clientY });
  };

  // ...or of the event the keyboard focus is on, next to it
  onCalendarFocusIn = e => {
    const eventElement = e.target && e.target.closest ? e.target.closest(EVENT_SELECTOR) : null;
    if (!eventElement) {
      return;
    }
    // a click or a tap also focuses the event it just showed: the card stays
    // where it is
    if (eventElement !== this.hoveredEvent || !this.state.details) {
      this.hoveredEvent = eventElement;
      this.showDetails(eventElement, null);
    }
    // a screen reader reads the card with the focused event
    e.target.setAttribute('aria-describedby', EVENT_DETAILS_ID);
    this.describedElement = e.target;
  };

  showDetails = (eventElement, pointer) => {
    const marker =
      eventElement &&
      (eventElement.matches('[data-event-id]') ? eventElement : eventElement.querySelector('[data-event-id]'));
    const eventId = marker && marker.getAttribute('data-event-id');
    if (!eventId) {
      this.hideDetails();
      return;
    }
    this.setState({ details: { eventId, pointer, anchor: getVisibleRect(eventElement) } });
  };

  hideDetails = () => {
    this.hoveredEvent = null;
    if (this.describedElement) {
      this.describedElement.removeAttribute('aria-describedby');
      this.describedElement = null;
    }
    if (this.state.details) {
      this.setState({ details: null });
    }
  };

  onRangeChange = range => {
    let from, to;
    if (Array.isArray(range)) {
      from = dayjs(range[0]).toDate();
      to = dayjs(range[range.length - 1])
        .add(1, 'day')
        .toDate();
    } else {
      from = dayjs(range.start).toDate();
      // `to` is exclusive: ask up to the midnight after the last visible day,
      // which the month (end of the week) and agenda (end of the day) views
      // still display
      to = dayjs(range.end)
        .add(1, 'day')
        .startOf('day')
        .toDate();
    }
    // remembered so a calendar.updated push can refetch the displayed range
    this.currentRange = { from, to };
    this.hideDetails();
    this.props.getEventsInRange(from, to);
  };

  onCalendarUpdated = () => {
    if (this.currentRange) {
      this.props.getEventsInRange(this.currentRange.from, this.currentRange.to);
    }
  };

  eventPropGetter = event => {
    const { now } = this.state;
    const eventProps = {
      className: cx({
        [style.pastEvent]: isPastEvent(event, now),
        [style.currentEvent]: isCurrentEvent(event, now)
      })
    };
    if (event.color) {
      eventProps.style = {
        backgroundColor: event.color,
        color: isBright(event.color) ? 'black' : 'white',
        '--event-color': event.color
      };
    }
    return eventProps;
  };

  onViewChange = newView => {
    localStorage.setItem('calendar_last_view', newView);
    this.setState({ view: newView });
  };

  componentWillMount() {
    dayjs.locale(this.props.user.language);

    let from = dayjs()
      .startOf('week')
      .subtract(1, 'day')
      .toDate();
    let to = dayjs()
      .endOf('week')
      .add(1, 'day')
      .toDate();

    switch (localStorage.getItem('calendar_last_view')) {
      case 'month':
        from = dayjs()
          .startOf('month')
          .subtract(7, 'day')
          .toDate();
        to = dayjs()
          .endOf('month')
          .add(7, 'day')
          .toDate();
        break;
      case 'day':
        from = dayjs()
          .subtract(1, 'day')
          .toDate();
        to = dayjs()
          .add(1, 'day')
          .toDate();
        break;
      case 'agenda':
        from = dayjs().toDate();
        to = dayjs()
          .add(1, 'month')
          .toDate();
        break;
    }
    this.currentRange = { from, to };
    this.props.getEventsInRange(from, to);
    this.props.getCalendarIntegrations();
    this.props.getCalendarUsers();
  }

  componentDidMount() {
    if (this.props.session && this.props.session.dispatcher) {
      this.props.session.dispatcher.addListener(WEBSOCKET_MESSAGE_TYPES.CALENDAR.UPDATED, this.onCalendarUpdated);
    }
    this.nowInterval = setInterval(() => this.setState({ now: new Date() }), MINUTE);
    // the card follows the pointer: a scroll leaves it behind
    window.addEventListener('scroll', this.hideDetails, true);
  }

  // the formats of the page and the first day of the week come from the
  // global locale of dayjs: follow a language that arrives after mount
  componentDidUpdate(prevProps) {
    const language = this.props.user && this.props.user.language;
    if (language && language !== (prevProps.user && prevProps.user.language)) {
      dayjs.locale(language);
      // this render already went out in the previous language
      this.forceUpdate();
    }
  }

  componentWillUnmount() {
    if (this.props.session && this.props.session.dispatcher) {
      this.props.session.dispatcher.removeListener(WEBSOCKET_MESSAGE_TYPES.CALENDAR.UPDATED, this.onCalendarUpdated);
    }
    clearInterval(this.nowInterval);
    window.removeEventListener('scroll', this.hideDetails, true);
  }

  render(props, { hiddenCalendars, now, details }) {
    // waits for the calendar integrations too, so the notice does not swap
    // its advice once they arrive
    const noCalendarConnected = props.calendars && props.calendars.length === 0 && props.calendarIntegrations;
    const calendars = props.calendars || [];
    const allEvents = props.eventsFormated || [];
    // only the calendars of the legend can be hidden: a hidden calendar that
    // left the list (no longer shared) would otherwise hide its events with no
    // way to show them again
    const hiddenListed = hiddenCalendars.filter(id => calendars.some(calendar => calendar.id === id));
    const events = allEvents.filter(event => !hiddenListed.includes(event.calendarId));
    const eventCounts = {};
    allEvents.forEach(event => {
      eventCounts[event.calendarId] = (eventCounts[event.calendarId] || 0) + 1;
    });
    const detailsEvent = details && allEvents.find(event => String(event.id) === details.eventId);
    // read by renderDayEvent and renderOwner, which react-big-calendar renders
    // with this render
    this.severalOwners = hasSeveralOwners(calendars, props.user);
    this.dayResources = this.getDayResources(calendars, events);
    const detailsCalendar = detailsEvent && calendars.find(calendar => calendar.id === detailsEvent.calendarId);
    return (
      <div class="page">
        {/* Same Horizon glass scene as the dashboard — the calendar lives in
            one deep glass card on the default scene */}
        <div class={cx('page-main', 'glass-theme', dashboardStyle.dashboardBackground, dashboardStyle.glassScene)}>
          <div class="my-3 my-md-5">
            <div class="container">
              <div class="row">
                <div class="col-md-12">
                  <div class="card">
                    <div class={cx('card-body', style.calendarCardBody)}>
                      {/* inside the card so it renders as the theme's quiet tinted notice */}
                      {noCalendarConnected && (
                        <NoCalendarConnected user={props.user} calendarIntegrations={props.calendarIntegrations} />
                      )}
                      <div class={style.calendarLayout}>
                        {calendars.length > 0 && (
                          <CalendarLegend
                            dictionary={this.props.intl.dictionary.calendar.legend}
                            calendars={calendars}
                            user={props.user}
                            users={props.calendarUsers}
                            integrations={props.calendarIntegrations}
                            hiddenCalendars={hiddenCalendars}
                            eventCounts={eventCounts}
                            onToggle={this.toggleCalendar}
                            onIsolate={this.isolateCalendar}
                            onShowAll={this.showAllCalendars}
                            dayColumns={this.state.view === 'day' ? this.state.dayColumns : null}
                            onDayColumnsChange={this.setDayColumns}
                          />
                        )}
                        <div
                          class={style.calendarMain}
                          onMouseOver={this.onCalendarMouseOver}
                          onMouseLeave={this.hideDetails}
                          onFocusIn={this.onCalendarFocusIn}
                          onFocusOut={this.hideDetails}
                        >
                          <Calendar
                            className={style.horizonCalendar}
                            localizer={localizer}
                            events={events}
                            popup
                            onRangeChange={this.onRangeChange}
                            defaultView={localStorage.getItem('calendar_last_view') || 'week'}
                            onView={this.onViewChange}
                            onNavigate={this.onNavigate}
                            resources={this.dayResources}
                            resourceAccessor="calendarId"
                            resourceIdAccessor="id"
                            resourceTitleAccessor="name"
                            culture={props.user.language}
                            messages={this.props.intl.dictionary.calendar}
                            scrollToTime={dayjs()
                              .subtract(2, 'hour')
                              .toDate()}
                            eventPropGetter={this.eventPropGetter}
                            components={this.components}
                            // the event card replaces the browser tooltip, which
                            // only repeated the title written in the event
                            tooltipAccessor={null}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          {/* in the themed scene for its tokens, outside the glass card: its
              backdrop filter would capture the fixed position */}
          {detailsEvent && (
            <EventDetails
              event={detailsEvent}
              calendar={detailsCalendar}
              ownerName={getCalendarOwnerName(detailsCalendar, props.user, props.calendarUsers)}
              now={now}
              position={details}
            />
          )}
        </div>
      </div>
    );
  }
}

export default connect(
  'eventsFormated,calendars,calendarIntegrations,calendarUsers,user,session',
  actions,
  dayjs
)(withIntlAsProp(CalendarPage));

import { Text } from 'preact-i18n';
import cx from 'classnames';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { Navigate } from 'react-big-calendar';
import {
  getCalendarColor,
  getCalendarOwnerName,
  getLastDay,
  isCurrentEvent,
  isMultiDayEvent,
  isPastEvent
} from './utils';
import style from './style.css';

dayjs.extend(relativeTime);

// the length of react-big-calendar's own agenda, which this view replaces
const DEFAULT_LENGTH = 30;

const sortEvents = (a, b) => b.allDay - a.allDay || a.start - b.start;

const AgendaEvent = ({ event, day, context }) => {
  const { now } = context;
  const calendar = context.calendars.find(oneCalendar => oneCalendar.id === event.calendarId);
  const start = dayjs(event.start);
  const end = dayjs(event.end);
  const current = isCurrentEvent(event, now);
  const past = isPastEvent(event, now);
  const multiDay = isMultiDayEvent(event);
  const days = getLastDay(event).diff(start.startOf('day'), 'day') + 1;
  // whose the calendar is, as in the event card: another member's first
  // name, nothing on the user's own. Its color says the calendar
  const ownerName = getCalendarOwnerName(calendar, context.user, context.users);
  let status = null;
  if (current) {
    status = (
      <span>
        <span class={style.agendaBadge}>
          <Text id="calendar.dayView.inProgress" />
        </span>
        <span class={style.agendaProgress} aria-hidden="true">
          <span style={{ width: `${((now - event.start) / (event.end - event.start)) * 100}%` }} />
        </span>
        <Text id="calendar.agendaView.endsIn" fields={{ relative: end.from(now) }} />
      </span>
    );
  } else if (past) {
    status = <Text id="calendar.eventDetails.ended" />;
  } else if (day.isSame(now, 'day')) {
    status = start.from(now);
  }
  return (
    <div
      class={cx(style.agendaEvent, { [style.agendaEventCurrent]: current, [style.agendaEventPast]: past })}
      style={{ '--calendar-color': getCalendarColor(calendar) }}
      // the page opens the event card on it, like on the events of the grids
      data-event-id={event.id}
      tabIndex={0}
      data-cy="calendar-agenda-event"
    >
      <div class={style.agendaTime}>
        {event.allDay && <Text id="calendar.agendaView.allDay" />}
        {!event.allDay && start.format('LT')}
        {!event.allDay && !multiDay && <span class={style.agendaTimeEnd}>{end.format('LT')}</span>}
      </div>
      <span class={style.agendaBar} aria-hidden="true" />
      <div class={style.agendaBody}>
        <div class={style.agendaTitle}>{event.title}</div>
        {/* whose, until when, where: no description, the event card has it */}
        {(ownerName || multiDay || event.location) && (
          <div class={style.agendaMeta} data-cy="calendar-agenda-meta">
            {ownerName && (
              <span data-cy="calendar-agenda-owner">
                <i class="fe fe-user" aria-hidden="true" />
                {ownerName}
              </span>
            )}
            {multiDay && (
              <span>
                <Text
                  id="calendar.agendaView.until"
                  fields={{
                    date: event.allDay ? getLastDay(event).format('ddd D MMM') : end.format('ddd D MMM LT')
                  }}
                />
                {event.allDay && (
                  <span>
                    , <Text id="calendar.eventDetails.dayCount" plural={days} fields={{ count: days }} />
                  </span>
                )}
              </span>
            )}
            {event.location && (
              // one line at most: the event card has it all
              <span class={style.agendaLocation} data-cy="calendar-agenda-location">
                <i class="fe fe-map-pin" aria-hidden="true" />
                {event.location}
              </span>
            )}
          </div>
        )}
      </div>
      <div class={style.agendaStatus}>{status}</div>
    </div>
  );
};

/**
 * The agenda of Gladys, in place of react-big-calendar's table: the coming
 * days one under the other (today, tomorrow, then the date), each event with
 * its times, the color of its calendar, where it takes place and whose it is
 * when it is another member's, and how it stands now; the event card, on a
 * click, has the rest.
 * An event over several days shows once, on its first day, then as a
 * reminder ("day 5/15") on the next ones; empty days fold into one line.
 * It keeps the range, navigation and title of the agenda it replaces.
 */
const AgendaView = ({ date, events, length = DEFAULT_LENGTH, localizer, calendarContext }) => {
  const first = dayjs(date).startOf('day');
  const last = dayjs(localizer.add(date, length, 'day')).startOf('day');
  const sorted = [...events].sort(sortEvents);
  const blocks = [];
  // a run of empty days names the events running through all of it: a new
  // run starts when that set changes
  let emptyDays = [];
  let emptyOngoing = [];
  const closeEmptyDays = () => {
    if (emptyDays.length) {
      blocks.push({ type: 'empty', days: emptyDays, ongoing: emptyOngoing.map(event => event.title) });
      emptyDays = [];
      emptyOngoing = [];
    }
  };
  const sameEvents = (a, b) => a.length === b.length && a.every(event => b.includes(event));
  for (let day = first; !day.isAfter(last); day = day.add(1, 'day')) {
    const onDay = sorted.filter(
      event =>
        !dayjs(event.start)
          .startOf('day')
          .isAfter(day) && !getLastDay(event).isBefore(day)
    );
    // an event already running when the range starts shows on its first day
    const starting = onDay.filter(event => day.isSame(first) || dayjs(event.start).isSame(day, 'day'));
    const ongoing = onDay.filter(event => !starting.includes(event));
    if (starting.length === 0) {
      if (emptyDays.length && !sameEvents(ongoing, emptyOngoing)) {
        closeEmptyDays();
      }
      emptyDays.push(day);
      emptyOngoing = ongoing;
    } else {
      closeEmptyDays();
      blocks.push({ type: 'day', day, starting, ongoing });
    }
  }
  closeEmptyDays();

  if (!blocks.some(block => block.type === 'day')) {
    return (
      <div class={style.agendaView}>
        <div class={style.agendaEmpty}>{localizer.messages.noEventsInRange}</div>
      </div>
    );
  }

  const { now } = calendarContext;
  const today = dayjs(now).startOf('day');
  return (
    <div class={style.agendaView} data-cy="calendar-agenda">
      {blocks.map(block => {
        if (block.type === 'empty') {
          const { days, ongoing } = block;
          return (
            <div class={style.agendaNothing} key={days[0].valueOf()} data-cy="calendar-agenda-nothing">
              {days.length === 1 ? (
                <Text id="calendar.agendaView.nothingOnDay" fields={{ date: days[0].format('dddd D MMMM') }} />
              ) : (
                <Text
                  id="calendar.agendaView.nothingFromTo"
                  fields={{ start: days[0].format('ddd D MMM'), end: days[days.length - 1].format('ddd D MMM') }}
                />
              )}
              {ongoing.length > 0 && (
                <span>
                  {' · '}
                  <Text id="calendar.agendaView.ongoing" fields={{ names: ongoing.join(', ') }} />
                </span>
              )}
            </div>
          );
        }
        const { day, starting, ongoing } = block;
        const isToday = day.isSame(today);
        const isTomorrow = day.isSame(today.add(1, 'day'));
        return (
          <section class={cx(style.agendaDay, { [style.agendaDayToday]: isToday })} key={day.valueOf()}>
            <div class={style.agendaDayHeader}>
              <span class={style.agendaDayNumber}>{day.format('DD')}</span>
              <span class={style.agendaDayLabel}>
                <b>
                  {isToday && <Text id="calendar.today" />}
                  {isTomorrow && <Text id="calendar.agendaView.tomorrow" />}
                  {!isToday && !isTomorrow && day.format('dddd')}
                </b>
                <span>{isToday || isTomorrow ? day.format('dddd D MMMM') : day.format('D MMMM')}</span>
              </span>
            </div>
            <div class={style.agendaEvents}>
              {ongoing.length > 0 && (
                <div class={style.agendaOngoing}>
                  {ongoing.map((event, index) => (
                    <span
                      class={style.agendaOngoingEvent}
                      key={event.id || index}
                      style={{
                        '--calendar-color': getCalendarColor(
                          calendarContext.calendars.find(calendar => calendar.id === event.calendarId)
                        )
                      }}
                    >
                      <span class={style.agendaOngoingDot} aria-hidden="true" />
                      {event.title} ·{' '}
                      <Text
                        id="calendar.agendaView.dayOf"
                        fields={{
                          day: day.diff(dayjs(event.start).startOf('day'), 'day') + 1,
                          total: getLastDay(event).diff(dayjs(event.start).startOf('day'), 'day') + 1
                        }}
                      />
                    </span>
                  ))}
                </div>
              )}
              {starting.map((event, index) => (
                <AgendaEvent event={event} day={day} context={calendarContext} key={event.id || index} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
};

AgendaView.range = (start, { length = DEFAULT_LENGTH, localizer }) => ({
  start,
  end: localizer.add(start, length, 'day')
});

AgendaView.navigate = (date, action, { length = DEFAULT_LENGTH, localizer }) => {
  switch (action) {
    case Navigate.PREVIOUS:
      return localizer.add(date, -length, 'day');
    case Navigate.NEXT:
      return localizer.add(date, length, 'day');
    default:
      return date;
  }
};

AgendaView.title = (start, { length = DEFAULT_LENGTH, localizer }) =>
  localizer.format({ start, end: localizer.add(start, length, 'day') }, 'agendaHeaderFormat');

export default AgendaView;

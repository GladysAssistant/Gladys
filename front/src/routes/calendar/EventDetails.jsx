import { Component } from 'preact';
import { Text } from 'preact-i18n';
import cx from 'classnames';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { getCalendarColor, getLastDay, isMultiDayEvent, isCurrentEvent, isPastEvent } from './utils';
import style from './style.css';

dayjs.extend(relativeTime);

const VIEWPORT_MARGIN = 8;

const When = ({ event }) => {
  const start = dayjs(event.start);
  if (event.allDay) {
    const lastDay = getLastDay(event);
    const days = lastDay.diff(start.startOf('day'), 'day') + 1;
    if (days === 1) {
      return (
        <span>
          {start.format('dddd LL')} · <Text id="calendar.allDay" />
        </span>
      );
    }
    return (
      <span>
        {start.format('ll')} → {lastDay.format('ll')} ·{' '}
        <Text id="calendar.eventDetails.dayCount" plural={days} fields={{ count: days }} />
      </span>
    );
  }
  const end = dayjs(event.end);
  if (isMultiDayEvent(event)) {
    return (
      <span>
        {start.format('ll LT')} → {end.format('ll LT')}
      </span>
    );
  }
  return (
    <span>
      {start.format('dddd LL')} · {start.format('LT')} – {end.format('LT')}
    </span>
  );
};

/**
 * The card of an event, shown while the pointer is on it (or on a tap): when,
 * from which calendar and whose, where, what, and whether it is happening.
 * It follows the pointer and stays inside the window.
 */
class EventDetails extends Component {
  place = () => {
    const card = this.base;
    if (!card) {
      return;
    }
    const { x, y } = this.props.position;
    const width = card.offsetWidth;
    const height = card.offsetHeight;
    const left = Math.min(Math.max(VIEWPORT_MARGIN, x + 12), window.innerWidth - width - VIEWPORT_MARGIN);
    let top = y + 18;
    if (top + height > window.innerHeight - VIEWPORT_MARGIN) {
      top = Math.max(VIEWPORT_MARGIN, y - height - 12);
    }
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  };

  componentDidMount() {
    this.place();
  }

  componentDidUpdate() {
    this.place();
  }

  render({ event, calendar, ownerName, source, now }) {
    const current = isCurrentEvent(event, now);
    return (
      <div class={style.eventDetails} id="calendar-event-details" role="tooltip" data-cy="calendar-event-details">
        <div class={style.eventDetailsTitle}>{event.title}</div>
        <div class={style.eventDetailsWhen}>
          <When event={event} />
        </div>
        {calendar && (
          <div class={style.eventDetailsRow}>
            <span
              class={style.eventDetailsDot}
              style={{ '--calendar-color': getCalendarColor(calendar) }}
              aria-hidden="true"
            />
            <span>
              {calendar.name}
              {ownerName === null && (
                <span>
                  {' · '}
                  <Text id="calendar.legend.me" />
                </span>
              )}
              {ownerName && ` · ${ownerName}`}
              {source && <span class={style.eventDetailsMuted}> ({source})</span>}
            </span>
          </div>
        )}
        {event.location && (
          <div class={cx(style.eventDetailsRow, style.eventDetailsMuted)}>
            <i class="fe fe-map-pin" aria-hidden="true" />
            <span>{event.location}</span>
          </div>
        )}
        {event.description && <div class={style.eventDetailsDescription}>{event.description}</div>}
        {current && (
          <span class={cx(style.eventDetailsStatus, style.eventDetailsStatusLive)}>
            <Text id="calendar.eventDetails.inProgress" fields={{ relative: dayjs(event.end).from(now) }} />
          </span>
        )}
        {!current && isPastEvent(event, now) && (
          <span class={style.eventDetailsStatus}>
            <Text id="calendar.eventDetails.ended" />
          </span>
        )}
      </div>
    );
  }
}

export default EventDetails;

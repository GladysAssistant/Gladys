import { Component } from 'preact';
import { Text } from 'preact-i18n';
import cx from 'classnames';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { getCalendarColor, getLastDay, isMultiDayEvent, isCurrentEvent, isPastEvent } from './utils';
import style from './style.css';

dayjs.extend(relativeTime);

const VIEWPORT_MARGIN = 8;
const EVENT_GAP = 8;
// below this width the card takes most of the screen: it is centered
const PHONE_WIDTH = 576;

const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

// The part of the page on screen: the visual viewport when the browser knows
// it (zoom, toolbars of a phone), in the coordinates of the fixed card
const getVisibleArea = () => {
  const viewport = window.visualViewport;
  if (viewport) {
    return { left: viewport.offsetLeft, top: viewport.offsetTop, width: viewport.width, height: viewport.height };
  }
  return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
};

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
 * It follows the mouse; on a phone, or for the keyboard focus, it goes under
 * the visible part of the event, else above it, else in the middle of the
 * screen. It always stays on screen, and is centered on a phone.
 */
class EventDetails extends Component {
  place = () => {
    const card = this.base;
    if (!card) {
      return;
    }
    const { pointer, anchor } = this.props.position;
    const area = getVisibleArea();
    const areaBottom = area.top + area.height;
    const width = card.offsetWidth;
    const height = card.offsetHeight;
    const minTop = area.top + VIEWPORT_MARGIN;
    const maxTop = areaBottom - height - VIEWPORT_MARGIN;
    const phone = area.width < PHONE_WIDTH;
    const followPointer = pointer && !phone;

    const left = phone ? area.left + (area.width - width) / 2 : (followPointer ? pointer.x : anchor.left) + 12;
    // the event may run under the bottom (or the top) of the screen: only its
    // part on screen counts
    const below = followPointer ? pointer.y + 18 : clamp(anchor.bottom, area.top, areaBottom) + EVENT_GAP;
    const above = (followPointer ? pointer.y - 12 : clamp(anchor.top, area.top, areaBottom) - EVENT_GAP) - height;
    let top;
    if (below <= maxTop) {
      top = below;
    } else if (above >= minTop) {
      top = above;
    } else {
      top = area.top + (area.height - height) / 2;
    }
    card.style.left = `${clamp(left, area.left + VIEWPORT_MARGIN, area.left + area.width - width - VIEWPORT_MARGIN)}px`;
    card.style.top = `${clamp(top, minTop, maxTop)}px`;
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

import dayjs from 'dayjs';
import { isMultiDayEvent } from './utils';
import style from './style.css';

// The content of an event in the grid. The id marks it in the DOM: the page
// finds which event the pointer or the focus is on to show its card.
export const CalendarEvent = ({ event, title }) => <span data-event-id={event.id}>{title}</span>;

// In the month view an event is a bare pill: the timed events of one day say
// when they start before their title.
export const MonthEvent = ({ event, title }) => (
  <span data-event-id={event.id}>
    {!event.allDay && !isMultiDayEvent(event) && (
      <span class={style.eventTime}>{dayjs(event.start).format('LT')} </span>
    )}
    {title}
  </span>
);

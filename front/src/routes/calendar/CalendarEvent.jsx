import dayjs from 'dayjs';
import { isMultiDayEvent } from './utils';
import style from './style.css';

// The pills of the month view and of the all-day rows (react-big-calendar's
// EventCell, the only one to pass `continuesPrior`) cannot take the keyboard
// focus, unlike the events of the time grid: their content does, so the
// keyboard reaches them and opens their card.
export const focusable = continuesPrior => (continuesPrior === undefined ? undefined : 0);

// The content of an event in the grid. The id marks it in the DOM: the page
// finds which event the pointer or the focus is on to show its card.
export const CalendarEvent = ({ event, title, continuesPrior }) => (
  <span data-event-id={event.id} tabIndex={focusable(continuesPrior)}>
    {title}
  </span>
);

// In the month view an event is a bare pill: the timed events of one day say
// when they start before their title.
export const MonthEvent = ({ event, title, continuesPrior }) => (
  <span data-event-id={event.id} tabIndex={focusable(continuesPrior)}>
    {!event.allDay && !isMultiDayEvent(event) && (
      <span class={style.eventTime}>{dayjs(event.start).format('LT')} </span>
    )}
    {title}
  </span>
);

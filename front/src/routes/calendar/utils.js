import dayjs from 'dayjs';
import { CALENDAR_TYPES } from '../../../../server/utils/constants';

// the theme accent, which the events of a calendar without color get
export const DEFAULT_CALENDAR_COLOR = '#3d6df0';

export const getCalendarColor = calendar => (calendar && calendar.color) || DEFAULT_CALENDAR_COLOR;

/**
 * The name of the external integration that publishes a calendar (at most 30
 * characters, the catalog title), null for a CalDAV or webcal calendar.
 */
export const getCalendarIntegrationName = (calendar, integrations) => {
  if (!calendar) {
    return null;
  }
  const integration = (integrations || []).find(oneIntegration => oneIntegration.id === calendar.service_id);
  if (!integration || calendar.type === CALENDAR_TYPES.CALDAV || calendar.type === CALENDAR_TYPES.WEBCAL) {
    return null;
  }
  return (integration.manifest && integration.manifest.name) || integration.name || null;
};

/**
 * Where a calendar comes from, as the legend names it: the protocol of a
 * CalDAV or webcal calendar, the name of the external integration that
 * publishes it. Null when nothing says. The event card names the integration
 * only: "CalDAV" tells most people nothing.
 */
export const getCalendarSource = (calendar, integrations) => {
  if (!calendar) {
    return null;
  }
  if (calendar.type === CALENDAR_TYPES.CALDAV) {
    return 'CalDAV';
  }
  if (calendar.type === CALENDAR_TYPES.WEBCAL) {
    return 'Webcal';
  }
  return getCalendarIntegrationName(calendar, integrations);
};

/**
 * The owner of a calendar: null when it is the current user's (the legend
 * groups them under "Me", the events name no one: no name means mine), else
 * the member's first name, or undefined when the household list does not know
 * them (yet).
 */
export const getCalendarOwnerName = (calendar, user, users) => {
  if (!calendar || !user || !calendar.user_id || calendar.user_id === user.id) {
    return null;
  }
  const owner = (users || []).find(oneUser => oneUser.id === calendar.user_id);
  return owner ? owner.firstname : undefined;
};

/**
 * Last day an event covers: the end of a full-day event is the midnight after
 * its last day (exclusive), and a timed event ending at midnight does not
 * reach the next day. A point-in-time event covers the day it starts.
 */
export const getLastDay = event => {
  const start = dayjs(event.start);
  let end = dayjs(event.end);
  end = event.allDay ? end.subtract(1, 'day') : end.subtract(1, 'millisecond');
  return (end.isBefore(start) ? start : end).startOf('day');
};

export const isMultiDayEvent = event => getLastDay(event).isAfter(dayjs(event.start).startOf('day'));

// full-day events are never "in progress": the day itself says it
export const isCurrentEvent = (event, now) => !event.allDay && event.start <= now && now < event.end;

export const isPastEvent = (event, now) => event.end <= now;

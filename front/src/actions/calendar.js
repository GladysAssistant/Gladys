import { CalendarGetEventsStatus } from '../utils/consts';

const HALF_A_DAY_IN_MS = 12 * 60 * 60 * 1000;

/**
 * Full-day events cover calendar dates (`end` exclusive) but are stored as
 * instants: at midnight UTC (CalDAV sync on a server running in UTC, events
 * created through the API) or at the midnight of the instance timezone
 * (external calendar integrations). In another browser timezone they no
 * longer fall on a local midnight (midnight UTC is 1am in Paris, 7pm the day
 * before in New York) and react-big-calendar spreads them over one more day.
 * Each bound is put back on the local midnight of the date it stands for: the
 * UTC date of a midnight UTC, else the nearest local midnight.
 */
const toLocalMidnight = date => {
  const utcMidnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  if (date.getTime() === utcMidnight) {
    return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  }
  const localMidnight = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  if (date.getTime() - localMidnight.getTime() > HALF_A_DAY_IN_MS) {
    localMidnight.setDate(localMidnight.getDate() + 1);
  }
  return localMidnight;
};

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"']+/gi;
const TRAILING_PUNCTUATION = /[).,;:!?]+$/;

/**
 * A link stands for its site: a meeting, ticket or map link runs to hundreds
 * of characters, and the views cannot open it anyway ("teams.microsoft.com"
 * says what the event needs).
 */
const shortenLinks = text =>
  text &&
  text.replace(URL_PATTERN, link => {
    const trailing = (link.match(TRAILING_PUNCTUATION) || [''])[0];
    const url = link.slice(0, link.length - trailing.length);
    try {
      return new URL(url).hostname.replace(/^www\./, '') + trailing;
    } catch (e) {
      return link;
    }
  });

const HTML_PATTERN = /<\/?[a-z][^>]*>|&(#?[a-z0-9]+);/i;
// a line of separators only: Google Meet's "-::~:~::~…::-", Teams' "____…"
const SEPARATOR_LINE = /^[-_=~:*.\s]{8,}$/;

/**
 * The description as text. Google and Outlook invitations put HTML in it
 * (stored as received): its line breaks are kept, its tags dropped, its
 * entities decoded; the separator lines of the meeting invitations go too.
 */
const toPlainText = text => {
  if (!text) {
    return text;
  }
  let plainText = text;
  if (HTML_PATTERN.test(plainText)) {
    const html = plainText
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
      .replace(/<li[^>]*>/gi, '• ');
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    parsed.querySelectorAll('script, style').forEach(element => element.remove());
    plainText = parsed.body.textContent || '';
  }
  return plainText
    .split('\n')
    .map(line => line.trim())
    .filter(line => !SEPARATOR_LINE.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

function createActions(store) {
  const actions = {
    async getEventsInRange(state, from, to) {
      store.setState({
        DeviceGetStatus: CalendarGetEventsStatus.Getting
      });
      try {
        const events = await state.httpClient.get('/api/v1/calendar/event', {
          from,
          to,
          shared: true
        });
        const calendars = await state.httpClient.get('/api/v1/calendar');
        const eventsFormated = events.map(event => {
          // the event may belong to a shared calendar absent from the list:
          // never crash the view on a missing calendar or color
          const calendar = calendars.find(oneCalendar => oneCalendar.id === event.calendar_id);
          const start = new Date(event.start);
          // `end` is optional (an external calendar integration may push
          // point-in-time events): new Date(null) would render in 1970
          const end = new Date(event.end || event.start);
          return {
            id: event.id,
            title: event.name,
            start: event.full_day ? toLocalMidnight(start) : start,
            end: event.full_day ? toLocalMidnight(end) : end,
            allDay: event.full_day,
            color: (calendar && calendar.color) || null,
            // the legend hides events by calendar, the event card says where
            // the event comes from and where it takes place: as text to
            // read, links shortened to their site
            calendarId: event.calendar_id,
            location: shortenLinks(event.location) || null,
            description: shortenLinks(toPlainText(event.description)) || null
          };
        });
        store.setState({
          eventsFormated,
          calendars,
          DeviceGetStatus: CalendarGetEventsStatus.Success
        });
      } catch (e) {
        store.setState({
          DeviceGetStatus: CalendarGetEventsStatus.Error
        });
      }
    },
    // the members of the household: the legend groups the calendars by their
    // owner, a calendar shared by another member is labelled with their name
    async getCalendarUsers(state) {
      try {
        // their first name only: the legend needs nothing else (no email)
        const users = await state.httpClient.get('/api/v1/user', { fields: 'id,firstname,selector' });
        store.setState({ calendarUsers: users || [] });
      } catch (e) {
        // without the list the legend still works, without the names
        store.setState({ calendarUsers: [] });
      }
    },
    // the installed external integrations of type "calendar": when the user
    // has no calendar yet, the page points them at the integration to enable
    // for their account instead of a vague "go to the integrations"
    async getCalendarIntegrations(state) {
      // cleared first: the list kept from a previous visit (an integration
      // installed since, from the catalog link) would show outdated advice
      // until the new list arrives
      store.setState({ calendarIntegrations: undefined });
      try {
        const integrations = await state.httpClient.get('/api/v1/external_integration');
        store.setState({
          calendarIntegrations: (integrations || []).filter(
            integration => integration.manifest && integration.manifest.type === 'calendar'
          )
        });
      } catch (e) {
        // without the list the notice still points at the catalog
        store.setState({ calendarIntegrations: [] });
      }
    }
  };
  return actions;
}

export default createActions;

import dayjs from 'dayjs';
import localizedFormat from 'dayjs/plugin/localizedFormat';

dayjs.extend(localizedFormat);

// A date and time opening a line, between brackets (the integration SDK) or
// not, only when it says its own time zone: `Z` or an offset. Without one,
// nothing tells which time it is, so the line is left as it is.
const LINE_TIMESTAMP = /^(\[?)(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(?:Z|[+-]\d{2}:\d{2}))(?=[\]\s]|$)/gm;

/**
 * @description Show the time opening each log line in the time zone of the
 * browser. The integrations write their logs in UTC. The offset stays
 * visible, so a copied line is never ambiguous.
 * @param {string} logs - Raw logs.
 * @param {string} [language] - Language of the user, for the order of the date.
 * @returns {string} The same logs, with local times.
 * @example
 * // in Paris: '[23/12/2026 20:21:43.390 +01:00] [INFO] Ready'
 * showLogsInLocalTime('[2026-12-23T19:21:43.390Z] [INFO] Ready', 'fr');
 */
export const showLogsInLocalTime = (logs, language) =>
  logs.replace(LINE_TIMESTAMP, (raw, bracket, timestamp, fraction) => {
    const date = dayjs(timestamp);
    if (!date.isValid()) {
      return raw;
    }
    const format = fraction ? 'L HH:mm:ss.SSS Z' : 'L HH:mm:ss Z';
    return `${bracket}${date.locale(language || 'en').format(format)}`;
  });

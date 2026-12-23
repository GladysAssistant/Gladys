import dayjs from 'dayjs';

// A date and time opening a line, between brackets (the integration SDK) or
// not, only when it says its own time zone: `Z` or an offset. Without one,
// nothing tells which time it is, so the line is left as it is.
const LINE_TIMESTAMP = /^(\[?)(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})(?=[\]\s]|$)/gm;

/**
 * @description Show the time opening each log line in the time zone of the
 * browser. The integrations write their logs in UTC. The offset stays visible
 * and the date starts with the year in every language, so a copied line is
 * never ambiguous.
 * @param {string} logs - Raw logs.
 * @returns {string} The same logs, with local times.
 * @example
 * // in Paris: '[2026-12-23 20:21:43.390 +01:00] [INFO] Ready'
 * showLogsInLocalTime('[2026-12-23T19:21:43.390Z] [INFO] Ready');
 */
export const showLogsInLocalTime = logs =>
  logs.replace(LINE_TIMESTAMP, (raw, bracket, dateTime, fraction = '', zone) => {
    // Browsers only have to read an offset written with its colon.
    const date = dayjs(`${dateTime}${zone.replace(/(\d{2})(\d{2})$/, '$1:$2')}`);
    // The fraction is the same in every zone: kept as written, however precise.
    return date.isValid() ? `${bracket}${date.format('YYYY-MM-DD HH:mm:ss')}${fraction} ${date.format('Z')}` : raw;
  });

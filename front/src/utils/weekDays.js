// The days of the week as the scenes store them, in the order of the week
export const WEEK_DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

// 2024-01-01 was a Monday
const MONDAY = Date.UTC(2024, 0, 1);
const ONE_DAY = 24 * 60 * 60 * 1000;

/**
 * @description The short names of the days of the week in the language of the user ("Mon",
 * "lun", "Mo"…), in the order of WEEK_DAYS; null when the browser cannot format them.
 * @param {string} language - The language of the user.
 * @returns {Array|null} The seven short names.
 * @example
 * getShortDayNames('fr'); // ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim']
 */
export const getShortDayNames = language => {
  try {
    const formatter = new Intl.DateTimeFormat(language || 'en', { weekday: 'short', timeZone: 'UTC' });
    return WEEK_DAYS.map((day, index) => formatter.format(new Date(MONDAY + index * ONE_DAY)).replace('.', ''));
  } catch (e) {
    return null;
  }
};

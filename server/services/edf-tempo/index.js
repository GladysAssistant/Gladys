const logger = require('../../utils/logger');

const edfTempoController = require('./controllers/edf-tempo.controller');
const {
  TEMPO_CALENDAR,
  TEMPO_CALENDAR_KEY,
  EDF_TEMPO_TEMPLATE,
} = require('../../lib/energy-contract/templates/internal');

const PEAK_STATES = {
  blue: 'blue',
  white: 'white',
  red: 'red',
  unknown: 'not-defined',
};

// Colours are published for the last 3 years on the first run, then from the last known day
const HISTORY_DAYS = 3 * 365;
const HISTORY_TAKE = 1000000;
const PUBLISH_CRON = '0 15 11,17 * * *';
// Tomorrow's colour is announced around 11:00 Paris time. The today / tomorrow answer carries no
// date and the Gladys Plus client caches it 30 minutes whatever the day: it is only read from
// 11:00 to 23:30, where its "tomorrow" is the next day without doubt.
const TOMORROW_FROM_MINUTES = 11 * 60;
const TOMORROW_UNTIL_MINUTES = 23 * 60 + 30;

module.exports = function EdfTempoService(gladys, serviceId) {
  const dayjs = require('dayjs');
  const utc = require('dayjs/plugin/utc');
  const timezone = require('dayjs/plugin/timezone');
  dayjs.extend(utc);
  dayjs.extend(timezone);
  let publishJob = null;

  /**
   * @description Publish the Tempo colours into the `tempo` tariff calendar (internal
   * provider of the energy contracts, docs/specs/energy-contracts.md 9.2): declares the
   * calendar, then upserts every day returned by Gladys Plus since the last known day, and
   * tomorrow's colour once it is known. Tomorrow's colour is only published when the calendar
   * will hold today (in the history answer, or already known): the next runs only ask for the
   * days after the last known one, so tomorrow alone would leave the missing days out for good.
   * Each source may fail alone: what the other one gave is still published; a run where the
   * history fails and nothing else can be published fails.
   * @returns {Promise<object|null>} The publication result, null when nothing to publish.
   * @example
   * await publishTempoCalendar();
   */
  async function publishTempoCalendar() {
    // the clock is read before any network call
    const now = dayjs().tz('Europe/Paris');
    const today = now.format('YYYY-MM-DD');
    const { calendar } = await gladys.energyContract.declareCalendar(TEMPO_CALENDAR, serviceId);
    const lastKnown = calendar.last_at ? dayjs(calendar.last_at).tz('Europe/Paris') : null;
    const from = lastKnown ? lastKnown.subtract(2, 'day') : now.subtract(HISTORY_DAYS, 'day');
    let days = [];
    let historyError = null;
    try {
      days = await gladys.gateway.getEdfTempoHistorical(from.format('YYYY-MM-DD'), HISTORY_TAKE);
    } catch (e) {
      historyError = e;
    }
    // one colour per date: a day given twice is published once, tomorrow's answer winning
    const colours = new Map();
    (days || [])
      .filter((day) => TEMPO_CALENDAR.values.includes(day.day_type))
      .forEach((day) => colours.set(day.created_at, day.day_type));
    // the next runs only ask for the days after the last known one: tomorrow alone, over days
    // the calendar does not hold yet, would leave them out for good
    const holdsToday = colours.has(today) || (lastKnown !== null && lastKnown.format('YYYY-MM-DD') >= today);
    // the history stops at today: tomorrow's colour comes from the today / tomorrow answer
    const minutes = now.hour() * 60 + now.minute();
    if (holdsToday && minutes >= TOMORROW_FROM_MINUTES && minutes < TOMORROW_UNTIL_MINUTES) {
      try {
        const { tomorrow } = await gladys.gateway.getEdfTempo();
        if (TEMPO_CALENDAR.values.includes(tomorrow)) {
          colours.set(now.add(1, 'day').format('YYYY-MM-DD'), tomorrow);
        }
      } catch (e) {
        logger.warn(`EDF Tempo: unable to get tomorrow's colour (${e.message})`);
      }
    }
    if (historyError) {
      // nothing else to publish: the run failed, it is not a run with nothing new
      if (colours.size === 0) {
        throw historyError;
      }
      logger.warn(`EDF Tempo: unable to get the colours history (${historyError.message})`);
    }
    const entries = Array.from(colours, ([date, value]) => ({ date, value }));
    if (entries.length === 0) {
      logger.info('EDF Tempo: no colour to publish');
      return null;
    }
    const result = await gladys.energyContract.publishCalendarEntries(TEMPO_CALENDAR_KEY, entries, {
      provider_service_id: serviceId,
    });
    logger.info(`EDF Tempo: ${result.count} day colour(s) published in the "${TEMPO_CALENDAR_KEY}" calendar`);
    return result;
  }

  /**
   * @public
   * @description This function starts the service.
   * @example
   * gladys.services.edf-tempo.start();
   */
  async function start() {
    logger.info('Starting EDF Tempo service');
    try {
      await publishTempoCalendar();
    } catch (e) {
      logger.warn(`EDF Tempo: unable to publish the colours (${e.message})`);
    }
    if (!publishJob) {
      // tomorrow's colour is known at 11:00 Paris time: publish after it, and once more later
      publishJob = gladys.scheduler.scheduleJob(PUBLISH_CRON, async () => {
        try {
          await publishTempoCalendar();
        } catch (e) {
          logger.warn(`EDF Tempo: unable to publish the colours (${e.message})`);
        }
      });
    }
  }

  /**
   * @public
   * @description This function stops the service.
   * @example
   * gladys.services.edf-tempo.stop();
   */
  async function stop() {
    logger.info('Stopping EDF Tempo service');
    if (publishJob) {
      gladys.scheduler.cancelJob(publishJob);
      publishJob = null;
    }
  }

  /**
   * @description Return EDF tempo data.
   * @returns {Promise<object>} - Return EDF tempo data data.
   * @example const data = await getEdfTempoStates();
   */
  async function getEdfTempoStates() {
    const today = dayjs();
    const todayHour = today.tz('Europe/Paris').hour();
    const data = await gladys.gateway.getEdfTempo();
    return {
      today_peak_state: PEAK_STATES[data.today],
      tomorrow_peak_state: PEAK_STATES[data.tomorrow],
      current_hour_peak_state: todayHour >= 6 && todayHour < 22 ? 'peak-hour' : 'off-peak-hour',
    };
  }

  return Object.freeze({
    start,
    stop,
    controllers: edfTempoController(getEdfTempoStates),
    getEdfTempoStates,
    publishTempoCalendar,
    // internal provider of the energy contracts capability (template + calendar)
    energyContracts: Object.freeze({ templates: [EDF_TEMPO_TEMPLATE], calendars: [TEMPO_CALENDAR] }),
  });
};

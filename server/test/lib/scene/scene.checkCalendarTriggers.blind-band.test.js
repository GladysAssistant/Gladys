/**
 * Defect under test: server/lib/scene/scene.checkCalendarTriggers.js (the match window).
 *
 * checkCalendarTriggers only runs from the "* * * * *" cron (scene.init.js), so it always
 * executes at second 0 of a minute. The match window is [target - 25s, target + 25s], a
 * 50-second window repeated every 60 seconds: the seconds 26..34 (mod 60) of an event's
 * start/end (after the whole-minute trigger duration is subtracted) fall in a permanent
 * gap covered by no tick window, and the "calendar event is coming" scene trigger never
 * fires for them (seconds 35..59 fire one minute late).
 *
 * This test pins the clock to the 12:01:00 tick and places one event at 12:10:30: with a
 * 10-minute trigger the tick targets 12:11:00, and [12:10:35, 12:11:25] misses 12:10:30.
 * A control event aligned on the minute (12:11:00) proves the harness itself.
 */

const sinon = require('sinon').createSandbox();

const { fake, useFakeTimers } = sinon;
const { expect } = require('chai');
const dayjs = require('dayjs');

require('dayjs/locale/en');
require('dayjs/locale/fr');
require('dayjs/locale/de');
require('dayjs/locale/es');

const LocalizedFormat = require('dayjs/plugin/localizedFormat');
const utc = require('dayjs/plugin/utc');
const EventEmitter = require('events');

const { EVENTS } = require('../../../utils/constants');
const SceneManager = require('../../../lib/scene');
const StateManager = require('../../../lib/state');
const Calendar = require('../../../lib/calendar');

dayjs.extend(LocalizedFormat);
dayjs.extend(utc);

const event = new EventEmitter();
const house = {
  get: fake.resolves([]),
};

describe('scene.checkCalendarTriggers — seconds blind band of the ±25s window', () => {
  const stateManager = new StateManager();
  const calendar = new Calendar();
  let sceneManager;
  let clock;
  const brain = {};
  // A minute boundary: the cron "* * * * *" fires exactly here.
  const now = new Date('2026-06-01T12:01:00.000Z');

  const createTriggerScene = async (name) =>
    sceneManager.create({
      name,
      icon: 'bell',
      triggers: [
        {
          type: EVENTS.CALENDAR.EVENT_IS_COMING,
          calendar_event_attribute: 'start',
          calendars: ['test-calendar'],
          calendar_event_name_comparator: 'has-any-name',
          calendar_event_name: 'unused',
          duration: 10,
          unit: 'minute',
        },
      ],
      actions: [[]],
      tags: [],
    });

  beforeEach(async () => {
    clock = useFakeTimers(now);
    brain.addNamedEntity = fake.returns(null);
    brain.removeNamedEntity = fake.returns(null);
    sceneManager = new SceneManager(stateManager, event, {}, {}, {}, house, {}, {}, {}, {}, brain);
    sceneManager.execute = fake.returns(null);
  });

  afterEach(() => {
    clock.restore();
  });

  it('should match an event whose start seconds fall in the 26..34 blind band', async () => {
    // 12:10:30 with a 10-minute trigger targets 12:11:00 at this tick: the old
    // [12:10:35, 12:11:25] window misses it by 5 seconds, every minute, forever.
    await calendar.createEvent('test-calendar', {
      id: 'b1a2c3d4-0000-4000-8000-000000000001',
      name: 'blind band event',
      start: dayjs(now)
        .add(9, 'minute')
        .add(30, 'second')
        .toDate(),
      end: dayjs(now)
        .add(10, 'minute')
        .add(30, 'second')
        .toDate(),
    });
    await createTriggerScene('check-events-blind-band');

    const idsOfEventsMatching = await sceneManager.checkCalendarTriggers();
    expect(idsOfEventsMatching).to.deep.equal(['b1a2c3d4-0000-4000-8000-000000000001']);
  });

  it('should still match an event aligned on the minute (control, unchanged behaviour)', async () => {
    await calendar.createEvent('test-calendar', {
      id: 'b1a2c3d4-0000-4000-8000-000000000002',
      name: 'aligned event',
      start: dayjs(now)
        .add(10, 'minute')
        .toDate(),
      end: dayjs(now)
        .add(11, 'minute')
        .toDate(),
    });
    await createTriggerScene('check-events-aligned');

    const idsOfEventsMatching = await sceneManager.checkCalendarTriggers();
    expect(idsOfEventsMatching).to.deep.equal(['b1a2c3d4-0000-4000-8000-000000000002']);
  });
});

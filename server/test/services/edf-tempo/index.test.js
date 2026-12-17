const { assert, expect } = require('chai');
const nock = require('nock');
const sinon = require('sinon').createSandbox();

const { fake, useFakeTimers } = sinon;
const EdfTempoService = require('../../../services/edf-tempo');
const { TEMPO_CALENDAR } = require('../../../lib/energy-contract/templates/internal');

const SERVICE_ID = '35deac79-f295-4adf-8512-f2f48e1ea0f8';

const buildGladys = (overrides = {}) => ({
  gateway: {
    getEdfTempo: fake.resolves({ today: 'blue', tomorrow: 'unknown' }),
    getEdfTempoHistorical: fake.resolves([
      { created_at: '2022-12-08', day_type: 'blue' },
      { created_at: '2022-12-09', day_type: 'red' },
      { created_at: '2022-12-10', day_type: 'unknown' },
    ]),
  },
  energyContract: {
    declareCalendar: fake.resolves({ calendar: { key: 'tempo', last_at: null }, accepted: true }),
    publishCalendarEntries: fake.resolves({ count: 2, changed_from: new Date('2022-12-08T05:00:00Z') }),
  },
  scheduler: {
    scheduleJob: fake.returns('tempo-job'),
    cancelJob: fake.returns(null),
  },
  ...overrides,
});

describe('EdfTempoService', () => {
  let clock;
  beforeEach(async () => {
    nock.cleanAll();
    clock = useFakeTimers(1670563437931);
  });
  afterEach(() => {
    clock.restore();
    nock.cleanAll();
  });
  it('should start the service, publish the tempo calendar and schedule its refresh once', async () => {
    const gladys = buildGladys();
    const edfTempoService = EdfTempoService(gladys, SERVICE_ID);
    await edfTempoService.start();
    expect(gladys.energyContract.declareCalendar.firstCall.args).to.deep.equal([TEMPO_CALENDAR, SERVICE_ID]);
    // first run: three years of history
    expect(gladys.gateway.getEdfTempoHistorical.firstCall.args[0]).to.equal('2019-12-10');
    expect(gladys.energyContract.publishCalendarEntries.firstCall.args).to.deep.equal([
      'tempo',
      [
        { date: '2022-12-08', value: 'blue' },
        { date: '2022-12-09', value: 'red' },
      ],
      { provider_service_id: SERVICE_ID },
    ]);
    expect(gladys.scheduler.scheduleJob.callCount).to.equal(1);
    await edfTempoService.start();
    expect(gladys.scheduler.scheduleJob.callCount).to.equal(1);
    expect(gladys.energyContract.publishCalendarEntries.callCount).to.equal(2);
    // the scheduled refresh publishes again, and survives a gateway error
    const refresh = gladys.scheduler.scheduleJob.firstCall.args[1];
    await refresh();
    expect(gladys.energyContract.publishCalendarEntries.callCount).to.equal(3);
    gladys.gateway.getEdfTempoHistorical = fake.rejects(new Error('offline'));
    await refresh();
    expect(gladys.energyContract.publishCalendarEntries.callCount).to.equal(3);
    await edfTempoService.stop();
    expect(gladys.scheduler.cancelJob.firstCall.args[0]).to.equal('tempo-job');
    await edfTempoService.stop();
    expect(gladys.scheduler.cancelJob.callCount).to.equal(1);
  });
  it('should resume from the last known day and skip an empty answer', async () => {
    const gladys = buildGladys();
    gladys.energyContract.declareCalendar = fake.resolves({
      calendar: { key: 'tempo', last_at: new Date('2022-12-09T05:00:00Z') },
      accepted: true,
    });
    gladys.gateway.getEdfTempoHistorical = fake.resolves([]);
    const edfTempoService = EdfTempoService(gladys, SERVICE_ID);
    expect(await edfTempoService.publishTempoCalendar()).to.equal(null);
    expect(gladys.gateway.getEdfTempoHistorical.firstCall.args[0]).to.equal('2022-12-07');
    expect(gladys.energyContract.publishCalendarEntries.callCount).to.equal(0);
  });
  it("should publish tomorrow's colour, which the history does not hold yet", async () => {
    // 11:15 in Paris, the first scheduled run
    clock.setSystemTime(Date.parse('2022-12-09T10:15:00Z'));
    const gladys = buildGladys();
    gladys.gateway.getEdfTempo = fake.resolves({ today: 'red', tomorrow: 'white' });
    const edfTempoService = EdfTempoService(gladys, SERVICE_ID);
    await edfTempoService.publishTempoCalendar();
    expect(gladys.energyContract.publishCalendarEntries.firstCall.args[1]).to.deep.equal([
      { date: '2022-12-08', value: 'blue' },
      { date: '2022-12-09', value: 'red' },
      { date: '2022-12-10', value: 'white' },
    ]);
  });
  it("should publish a day given twice only once, tomorrow's answer winning", async () => {
    clock.setSystemTime(Date.parse('2022-12-09T10:15:00Z'));
    const gladys = buildGladys();
    gladys.gateway.getEdfTempoHistorical = fake.resolves([
      { created_at: '2022-12-09', day_type: 'red' },
      { created_at: '2022-12-10', day_type: 'blue' },
    ]);
    gladys.gateway.getEdfTempo = fake.resolves({ today: 'red', tomorrow: 'white' });
    const edfTempoService = EdfTempoService(gladys, SERVICE_ID);
    await edfTempoService.publishTempoCalendar();
    expect(gladys.energyContract.publishCalendarEntries.firstCall.args[1]).to.deep.equal([
      { date: '2022-12-09', value: 'red' },
      { date: '2022-12-10', value: 'white' },
    ]);
  });
  it("should read tomorrow's colour only from 11:00 to 23:30 Paris time", async () => {
    const gladys = buildGladys();
    gladys.gateway.getEdfTempo = fake.resolves({ today: 'red', tomorrow: 'white' });
    const edfTempoService = EdfTempoService(gladys, SERVICE_ID);
    // 10:59 and 23:30 in Paris (09:59 and 22:30 UTC): the answer may be a cached one of the
    // day before, it is not read
    clock.setSystemTime(Date.parse('2022-12-09T09:59:00Z'));
    await edfTempoService.publishTempoCalendar();
    clock.setSystemTime(Date.parse('2022-12-09T22:30:00Z'));
    await edfTempoService.publishTempoCalendar();
    expect(gladys.gateway.getEdfTempo.callCount).to.equal(0);
    // 23:29 in Paris: tomorrow is the 10th
    clock.setSystemTime(Date.parse('2022-12-09T22:29:00Z'));
    await edfTempoService.publishTempoCalendar();
    expect(gladys.gateway.getEdfTempo.callCount).to.equal(1);
    expect(gladys.energyContract.publishCalendarEntries.thirdCall.args[1][2]).to.deep.equal({
      date: '2022-12-10',
      value: 'white',
    });
  });
  it("should still publish the history when tomorrow's colour cannot be read", async () => {
    clock.setSystemTime(Date.parse('2022-12-09T10:15:00Z'));
    const gladys = buildGladys();
    gladys.gateway.getEdfTempo = fake.rejects(new Error('RTE unavailable'));
    const edfTempoService = EdfTempoService(gladys, SERVICE_ID);
    await edfTempoService.publishTempoCalendar();
    expect(gladys.energyContract.publishCalendarEntries.firstCall.args[1]).to.deep.equal([
      { date: '2022-12-08', value: 'blue' },
      { date: '2022-12-09', value: 'red' },
    ]);
  });
  it("should still publish tomorrow's colour when the history cannot be read", async () => {
    clock.setSystemTime(Date.parse('2022-12-09T10:15:00Z'));
    const gladys = buildGladys();
    // the calendar already holds today
    gladys.energyContract.declareCalendar = fake.resolves({
      calendar: { key: 'tempo', last_at: new Date('2022-12-09T05:00:00Z') },
      accepted: true,
    });
    gladys.gateway.getEdfTempoHistorical = fake.rejects(new Error('offline'));
    gladys.gateway.getEdfTempo = fake.resolves({ today: 'red', tomorrow: 'red' });
    const edfTempoService = EdfTempoService(gladys, SERVICE_ID);
    await edfTempoService.publishTempoCalendar();
    expect(gladys.energyContract.publishCalendarEntries.firstCall.args[1]).to.deep.equal([
      { date: '2022-12-10', value: 'red' },
    ]);
  });
  it('should not publish tomorrow alone when the history cannot be read and days are missing', async () => {
    clock.setSystemTime(Date.parse('2022-12-09T10:15:00Z'));
    const gladys = buildGladys();
    gladys.gateway.getEdfTempoHistorical = fake.rejects(new Error('offline'));
    gladys.gateway.getEdfTempo = fake.resolves({ today: 'red', tomorrow: 'red' });
    const edfTempoService = EdfTempoService(gladys, SERVICE_ID);
    // first run: the calendar is empty, the three years of history are asked again next time
    await assert.isRejected(edfTempoService.publishTempoCalendar(), 'offline');
    // the calendar stops yesterday: today would be skipped by the next runs
    gladys.energyContract.declareCalendar = fake.resolves({
      calendar: { key: 'tempo', last_at: new Date('2022-12-08T05:00:00Z') },
      accepted: true,
    });
    await assert.isRejected(edfTempoService.publishTempoCalendar(), 'offline');
    expect(gladys.energyContract.publishCalendarEntries.callCount).to.equal(0);
  });
  it('should not publish tomorrow alone when the history answers but does not reach today', async () => {
    clock.setSystemTime(Date.parse('2022-12-09T10:15:00Z'));
    const gladys = buildGladys();
    // the calendar stops five days ago
    gladys.energyContract.declareCalendar = fake.resolves({
      calendar: { key: 'tempo', last_at: new Date('2022-12-04T05:00:00Z') },
      accepted: true,
    });
    gladys.gateway.getEdfTempo = fake.resolves({ today: 'red', tomorrow: 'red' });
    const edfTempoService = EdfTempoService(gladys, SERVICE_ID);
    // an empty history: nothing is published, the next run asks for the same days again
    gladys.gateway.getEdfTempoHistorical = fake.resolves([]);
    expect(await edfTempoService.publishTempoCalendar()).to.equal(null);
    expect(gladys.energyContract.publishCalendarEntries.callCount).to.equal(0);
    // a history that stops before today: its days are published, tomorrow is not
    gladys.gateway.getEdfTempoHistorical = fake.resolves([
      { created_at: '2022-12-05', day_type: 'blue' },
      { created_at: '2022-12-06', day_type: 'white' },
    ]);
    await edfTempoService.publishTempoCalendar();
    expect(gladys.energyContract.publishCalendarEntries.firstCall.args[1]).to.deep.equal([
      { date: '2022-12-05', value: 'blue' },
      { date: '2022-12-06', value: 'white' },
    ]);
    expect(gladys.gateway.getEdfTempo.callCount).to.equal(0);
  });
  it('should fail the run when the history cannot be read and there is nothing else to publish', async () => {
    // 06:23 in Paris: tomorrow's colour is not read yet
    const gladys = buildGladys();
    gladys.energyContract.declareCalendar = fake.resolves({
      calendar: { key: 'tempo', last_at: new Date('2022-12-09T05:00:00Z') },
      accepted: true,
    });
    gladys.gateway.getEdfTempoHistorical = fake.rejects(new Error('offline'));
    const edfTempoService = EdfTempoService(gladys, SERVICE_ID);
    await assert.isRejected(edfTempoService.publishTempoCalendar(), 'offline');
    expect(gladys.energyContract.publishCalendarEntries.callCount).to.equal(0);
  });
  it('should not take a history answer of an unexpected shape for an unreachable history', async () => {
    clock.setSystemTime(Date.parse('2022-12-09T10:15:00Z'));
    const gladys = buildGladys();
    gladys.energyContract.declareCalendar = fake.resolves({
      calendar: { key: 'tempo', last_at: new Date('2022-12-09T05:00:00Z') },
      accepted: true,
    });
    gladys.gateway.getEdfTempoHistorical = fake.resolves({ status: 'error' });
    gladys.gateway.getEdfTempo = fake.resolves({ today: 'red', tomorrow: 'red' });
    const edfTempoService = EdfTempoService(gladys, SERVICE_ID);
    await assert.isRejected(edfTempoService.publishTempoCalendar(), TypeError);
    expect(gladys.energyContract.publishCalendarEntries.callCount).to.equal(0);
  });
  it('should start even when the calendar cannot be published', async () => {
    const gladys = buildGladys();
    gladys.energyContract.declareCalendar = fake.rejects(new Error('db down'));
    const edfTempoService = EdfTempoService(gladys, SERVICE_ID);
    await edfTempoService.start();
    expect(gladys.scheduler.scheduleJob.callCount).to.equal(1);
    expect(edfTempoService.energyContracts.templates[0].key).to.equal('edf-tempo');
    expect(edfTempoService.energyContracts.calendars[0].key).to.equal('tempo');
  });
  it('should get data', async () => {
    const edfTempoService = EdfTempoService(buildGladys(), SERVICE_ID);
    const data = await edfTempoService.getEdfTempoStates();
    expect(data).to.deep.equal({
      today_peak_state: 'blue',
      tomorrow_peak_state: 'not-defined',
      current_hour_peak_state: 'peak-hour',
    });
  });
});

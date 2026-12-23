const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const db = require('../../../models');
const { getValuesInForce } = require('../../../lib/device/device.getValuesInForce');

const FEATURE_ID = 'ca91dfdf-55b2-4cf8-a58b-99c0fbf6f5e7';
const ONE_HOUR = 60 * 60 * 1000;
const ONE_DAY = 24 * ONE_HOUR;
const NOW = 1635131280000;

// Same shift as device.getDeviceFeaturesAggregates applies to the bounds of its queries
const shiftForQuery = (date) => {
  const shifted = new Date(date.getTime());
  shifted.setMinutes(shifted.getMinutes() - shifted.getTimezoneOffset());
  return shifted;
};

const buildPeriod = (offsetInMs = 0) => {
  const endDate = new Date(NOW - offsetInMs);
  const startDate = new Date(NOW - offsetInMs - ONE_DAY);
  return {
    startDate,
    endDate,
    startDateForQuery: shiftForQuery(startDate),
    endDateForQuery: shiftForQuery(endDate),
  };
};

const recorded = (date, value) => ({
  created_at: date,
  value,
  max_value: value,
  min_value: value,
  sum_value: value,
  count_value: 1,
});

const NONE = { value_at_start: null, value_at_end: null };

describe('Device.getValuesInForce', () => {
  beforeEach(async () => {
    await db.duckDbWriteConnectionAllAsync('DELETE FROM t_device_feature_state');
  });
  afterEach(() => {
    sinon.restore();
  });

  it('should give a setpoint left as it is for months at both bounds, without any query', async () => {
    const queryStub = sinon.spy(db, 'duckDbReadConnectionAllAsync');
    // An MQTT setpoint set to frost protection at the end of April
    const deviceFeature = {
      id: FEATURE_ID,
      read_only: false,
      last_value: 7,
      last_value_changed: new Date(NOW - 180 * ONE_DAY),
    };
    const valuesInForce = await getValuesInForce({ deviceFeature, values: [], ...buildPeriod(), withEnd: true });
    expect(valuesInForce).to.deep.equal({ value_at_start: 7, value_at_end: 7 });
    expect(queryStub.called).to.equal(false);
  });

  it('should give the value in force before a setpoint changed during the period', async () => {
    await db.duckDbInsertState(FEATURE_ID, 7, new Date(NOW - 3 * ONE_DAY));
    const changeDate = new Date(NOW - 2 * ONE_HOUR);
    await db.duckDbInsertState(FEATURE_ID, 19, changeDate);
    const deviceFeature = { id: FEATURE_ID, read_only: false, last_value: 19, last_value_changed: changeDate };
    const values = [recorded(changeDate, 19)];
    const valuesInForce = await getValuesInForce({ deviceFeature, values, ...buildPeriod(), withEnd: true });
    expect(valuesInForce).to.deep.equal({ value_at_start: 7, value_at_end: 19 });
    // The recorded values are never changed
    expect(values).to.deep.equal([recorded(changeDate, 19)]);
  });

  it('should give the last recorded state, not the value in RAM, at the end of a past period', async () => {
    await db.duckDbInsertState(FEATURE_ID, 18, new Date(NOW - 30 * ONE_HOUR));
    await db.duckDbInsertState(FEATURE_ID, 20, new Date(NOW - 26 * ONE_HOUR));
    // Changed again after the end of the displayed period
    await db.duckDbInsertState(FEATURE_ID, 7, new Date(NOW - ONE_HOUR));
    const deviceFeature = {
      id: FEATURE_ID,
      read_only: false,
      last_value: 7,
      last_value_changed: new Date(NOW - ONE_HOUR),
    };
    // Period from 48h ago to 24h ago
    const valuesInForce = await getValuesInForce({
      deviceFeature,
      values: [recorded(new Date(NOW - 30 * ONE_HOUR), 19)],
      ...buildPeriod(ONE_DAY),
      withEnd: true,
    });
    expect(valuesInForce).to.deep.equal({ value_at_start: null, value_at_end: 20 });
  });

  it('should only read the last week before the period when a state was recorded during it', async () => {
    await db.duckDbInsertState(FEATURE_ID, 7, new Date(NOW - 3 * ONE_DAY));
    const changeDate = new Date(NOW - 2 * ONE_HOUR);
    await db.duckDbInsertState(FEATURE_ID, 19, changeDate);
    const queryStub = sinon.spy(db, 'duckDbReadConnectionAllAsync');
    const deviceFeature = { id: FEATURE_ID, read_only: false, last_value: 19, last_value_changed: changeDate };
    const period = buildPeriod();
    await getValuesInForce({ deviceFeature, values: [recorded(changeDate, 19)], ...period, withEnd: true });
    // The end is read from RAM: one query, for the start
    expect(queryStub.callCount).to.equal(1);
    const [query, featureId, from, to] = queryStub.firstCall.args;
    expect(query).to.contain('created_at > ?');
    expect(featureId).to.equal(FEATURE_ID);
    expect(from.getTime()).to.equal(period.startDateForQuery.getTime() - 7 * ONE_DAY);
    expect(to.getTime()).to.equal(period.startDateForQuery.getTime());
  });

  it('should read the older history when nothing was recorded during the last week before the period', async () => {
    await db.duckDbInsertState(FEATURE_ID, 7, new Date(NOW - 60 * ONE_DAY));
    const changeDate = new Date(NOW - 2 * ONE_HOUR);
    await db.duckDbInsertState(FEATURE_ID, 19, changeDate);
    const queryStub = sinon.spy(db, 'duckDbReadConnectionAllAsync');
    const deviceFeature = { id: FEATURE_ID, read_only: false, last_value: 19, last_value_changed: changeDate };
    const valuesInForce = await getValuesInForce({
      deviceFeature,
      values: [recorded(changeDate, 19)],
      ...buildPeriod(),
      withEnd: true,
    });
    expect(queryStub.callCount).to.equal(2);
    expect(queryStub.secondCall.args[0]).to.not.contain('created_at > ?');
    expect(valuesInForce.value_at_start).to.equal(7);
  });

  it('should read the history when the date of the last change is not valid', async () => {
    await db.duckDbInsertState(FEATURE_ID, 7, new Date(NOW - 3 * ONE_DAY));
    const deviceFeature = { id: FEATURE_ID, read_only: false, last_value: 7, last_value_changed: 'not a date' };
    const valuesInForce = await getValuesInForce({ deviceFeature, values: [], ...buildPeriod(), withEnd: true });
    expect(valuesInForce).to.deep.equal({ value_at_start: 7, value_at_end: 7 });
  });

  it('should give nothing when no state was ever recorded', async () => {
    const deviceFeature = { id: FEATURE_ID, read_only: false, last_value: null, last_value_changed: null };
    const valuesInForce = await getValuesInForce({ deviceFeature, values: [], ...buildPeriod(), withEnd: true });
    expect(valuesInForce).to.deep.equal(NONE);
  });

  it('should give no end when no state is found at the end of the period', async () => {
    // States recorded only after the period, e.g. imported afterwards
    const deviceFeature = {
      id: FEATURE_ID,
      read_only: false,
      last_value: 19,
      last_value_changed: new Date(NOW + ONE_HOUR),
    };
    const valuesInForce = await getValuesInForce({
      deviceFeature,
      values: [recorded(new Date(NOW - 12 * ONE_HOUR), 19)],
      ...buildPeriod(),
      withEnd: true,
    });
    expect(valuesInForce).to.deep.equal(NONE);
  });

  it('should only give the start of a switch, whose timeline carries its last segment itself', async () => {
    const queryStub = sinon.spy(db, 'duckDbReadConnectionAllAsync');
    const deviceFeature = {
      id: FEATURE_ID,
      type: 'binary',
      read_only: false,
      last_value: 1,
      last_value_changed: new Date(NOW - 3 * ONE_DAY),
    };
    const valuesInForce = await getValuesInForce({ deviceFeature, values: [], ...buildPeriod(), withEnd: false });
    expect(valuesInForce).to.deep.equal({ value_at_start: 1, value_at_end: null });
    expect(queryStub.called).to.equal(false);
  });

  it('should give nothing for a measure, even with a state recorded before the period', async () => {
    await db.duckDbInsertState(FEATURE_ID, 21, new Date(NOW - 2 * ONE_DAY));
    const queryStub = sinon.spy(db, 'duckDbReadConnectionAllAsync');
    const deviceFeature = {
      id: FEATURE_ID,
      read_only: true,
      last_value: 21,
      last_value_changed: new Date(NOW - 2 * ONE_DAY),
    };
    const valuesInForce = await getValuesInForce({ deviceFeature, values: [], ...buildPeriod(), withEnd: true });
    expect(valuesInForce).to.deep.equal(NONE);
    expect(queryStub.called).to.equal(false);
  });

  it('should give nothing for a sensor on a timeline: a silent door sensor is not a state held', async () => {
    const deviceFeature = {
      id: FEATURE_ID,
      type: 'binary',
      read_only: true,
      last_value: 1,
      last_value_changed: new Date(NOW - 30 * ONE_DAY),
    };
    const valuesInForce = await getValuesInForce({ deviceFeature, values: [], ...buildPeriod(), withEnd: false });
    expect(valuesInForce).to.deep.equal(NONE);
  });

  it('should give nothing for a feature that does not say whether it is set', async () => {
    const deviceFeature = { id: FEATURE_ID, last_value: 21, last_value_changed: new Date(NOW - 2 * ONE_DAY) };
    const valuesInForce = await getValuesInForce({ deviceFeature, values: [], ...buildPeriod(), withEnd: true });
    expect(valuesInForce).to.deep.equal(NONE);
  });

  it('should give nothing for a feature that keeps no history, without any query', async () => {
    const queryStub = sinon.spy(db, 'duckDbReadConnectionAllAsync');
    const deviceFeature = {
      id: FEATURE_ID,
      read_only: false,
      keep_history: false,
      last_value: 7,
      last_value_changed: new Date(NOW - 180 * ONE_DAY),
    };
    const valuesInForce = await getValuesInForce({ deviceFeature, values: [], ...buildPeriod(), withEnd: true });
    expect(valuesInForce).to.deep.equal(NONE);
    expect(queryStub.called).to.equal(false);
  });
});

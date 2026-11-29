import dayjs from 'dayjs';

import { DEVICE_FEATURE_UNITS } from '../../../../../server/utils/constants';

// The units whose values are better lower: a variation that goes down is shown as good news
const UNITS_WHEN_DOWN_IS_POSITIVE = [
  DEVICE_FEATURE_UNITS.WATT_HOUR,
  DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
  DEVICE_FEATURE_UNITS.WATT,
  DEVICE_FEATURE_UNITS.KILOWATT,
  DEVICE_FEATURE_UNITS.AQI,
  DEVICE_FEATURE_UNITS.PPM,
  DEVICE_FEATURE_UNITS.PPB,
  DEVICE_FEATURE_UNITS.DECIBEL,
  DEVICE_FEATURE_UNITS.UV_INDEX
];

const ONE_HOUR_IN_MINUTES = 60;
const TWELVE_HOURS_IN_MINUTES = 12 * 60;
const ONE_DAY_IN_MINUTES = 24 * 60;
const THREE_DAYS_IN_MINUTES = 3 * 24 * 60;
const SEVEN_DAYS_IN_MINUTES = 7 * 24 * 60;
const THIRTY_DAYS_IN_MINUTES = 30 * 24 * 60;
const THREE_MONTHS_IN_MINUTES = 3 * 30 * 24 * 60;
const ONE_YEAR_IN_MINUTES = 365 * 24 * 60;

const intervalByName = {
  'last-hour': ONE_HOUR_IN_MINUTES,
  'last-twelve-hours': TWELVE_HOURS_IN_MINUTES,
  'last-day': ONE_DAY_IN_MINUTES,
  'last-three-days': THREE_DAYS_IN_MINUTES,
  'last-week': SEVEN_DAYS_IN_MINUTES,
  'last-month': THIRTY_DAYS_IN_MINUTES,
  'last-three-months': THREE_MONTHS_IN_MINUTES,
  'last-year': ONE_YEAR_IN_MINUTES
};

const INTERVAL_LABELS = {
  [ONE_HOUR_IN_MINUTES]: 'dashboard.boxes.chart.lastHour',
  [TWELVE_HOURS_IN_MINUTES]: 'dashboard.boxes.chart.lastTwelveHours',
  [ONE_DAY_IN_MINUTES]: 'dashboard.boxes.chart.lastDay',
  [THREE_DAYS_IN_MINUTES]: 'dashboard.boxes.chart.lastThreeDays',
  [SEVEN_DAYS_IN_MINUTES]: 'dashboard.boxes.chart.lastSevenDays',
  [THIRTY_DAYS_IN_MINUTES]: 'dashboard.boxes.chart.lastThirtyDays',
  [THREE_MONTHS_IN_MINUTES]: 'dashboard.boxes.chart.lastThreeMonths',
  [ONE_YEAR_IN_MINUTES]: 'dashboard.boxes.chart.lastYear'
};

// The periods offered by the period menu, shortest first. A binary (timeline) chart stops at one
// day: beyond that its segments are too thin to be read.
const ALL_INTERVALS = [
  ONE_HOUR_IN_MINUTES,
  TWELVE_HOURS_IN_MINUTES,
  ONE_DAY_IN_MINUTES,
  THREE_DAYS_IN_MINUTES,
  SEVEN_DAYS_IN_MINUTES,
  THIRTY_DAYS_IN_MINUTES,
  THREE_MONTHS_IN_MINUTES,
  ONE_YEAR_IN_MINUTES
];
const TIMELINE_INTERVALS = [ONE_HOUR_IN_MINUTES, TWELVE_HOURS_IN_MINUTES, ONE_DAY_IN_MINUTES];

const getIntervals = chartType => (chartType === 'timeline' ? TIMELINE_INTERVALS : ALL_INTERVALS);

const notNullNotUndefined = value => {
  return value !== undefined && value !== null;
};

const average = arr => arr.reduce((p, c) => p + c, 0) / arr.length;

const roundWith2DecimalIfNeeded = value => {
  if (!notNullNotUndefined(value)) {
    return null;
  }
  // we want to avoid displaying "15.00" if it's just 15
  if (Number.isInteger(value)) {
    return Math.round(value);
  }
  return parseFloat(value).toFixed(2);
};

const calculateVariation = (firstValue, lastValue) => {
  if (!notNullNotUndefined(firstValue) || !notNullNotUndefined(lastValue)) {
    return null;
  }
  if (firstValue === 0 && lastValue === 0) {
    return 0;
  }
  if (firstValue === 0 && lastValue > firstValue) {
    return Infinity;
  }
  if (firstValue === 0 && lastValue < firstValue) {
    return -Infinity;
  }
  return Math.round(((lastValue - firstValue) / Math.abs(firstValue)) * 100);
};

// The period a chart shows, as one value: what the series loaded for a period are tagged with
const getPeriodKey = (interval, offset) => `${interval}:${offset}`;

// Compute the values displayed in the header of the box (last value, its unit, and the variation
// over the period) from the per-series summaries ({ firstValue, lastValue, unit }, null for a
// series with no value), ignoring the series hidden by the user in the chart legend.
// When every series has the same unit, the header averages the visible ones, and the variation is
// the one of the averaged value, so the two numbers describe the same thing: "the average of the
// visible series is now X, that is Y% more/less than at the start of the period". Values of
// different units cannot be averaged: the header is then the first visible series alone, with its
// own unit — hiding that one hands the header to the next, rather than leaving it empty.
const getHeaderValues = (featuresSummary, hiddenSeriesIndexes, allUnitsAreSame) => {
  const visibleSummaries = featuresSummary.filter(
    (summary, index) => summary !== null && !hiddenSeriesIndexes.includes(index)
  );
  if (visibleSummaries.length === 0) {
    return { variation: undefined, lastValueRounded: null, unit: undefined, variationDownIsPositive: false };
  }
  const summaries = allUnitsAreSame ? visibleSummaries : [visibleSummaries[0]];
  const firstValue = average(summaries.map(summary => summary.firstValue));
  const lastValue = average(summaries.map(summary => summary.lastValue));
  const { unit } = summaries[0];
  return {
    variation: calculateVariation(firstValue, lastValue),
    lastValueRounded: roundWith2DecimalIfNeeded(lastValue),
    unit,
    variationDownIsPositive: UNITS_WHEN_DOWN_IS_POSITIVE.includes(unit)
  };
};

const formatRange = (startDate, endDate, withTime, language) => {
  const format = withTime ? 'D MMM, HH:mm' : 'D MMM YYYY';
  return `${startDate.locale(language).format(format)} → ${endDate.locale(language).format(format)}`;
};

const getPeriodLabel = (interval, offset, language) => {
  const endDate = dayjs().subtract(offset, 'minute');
  const startDate = endDate.subtract(interval, 'minute');
  return formatRange(startDate, endDate, interval <= ONE_DAY_IN_MINUTES, language);
};

// The label of a range zoomed on in the chart: with the time as soon as the range is short enough
// for two of its days to read the same otherwise, and the day said once when it starts and ends
// on the same one ("27 Nov, 04:36 → 09:35")
const getRangeLabel = (range, language) => {
  const startDate = dayjs(range.min);
  const endDate = dayjs(range.max);
  const withTime = endDate.diff(startDate, 'minute') <= THREE_DAYS_IN_MINUTES;
  if (withTime && startDate.isSame(endDate, 'day')) {
    return `${startDate.locale(language).format('D MMM, HH:mm')} → ${endDate.format('HH:mm')}`;
  }
  return formatRange(startDate, endDate, withTime, language);
};

// Min / average / max / last value of each series ([[timestamp, value], ...]), over the range of
// the x axis being looked at (the whole period when `range` is null). A series with no value in the
// range gets null: there is nothing to say about it.
const getSeriesStats = (series, range) =>
  series.map(oneSeries => {
    let min = null;
    let max = null;
    let last = null;
    let sum = 0;
    let count = 0;
    oneSeries.data.forEach(([timestamp, value]) => {
      if (!notNullNotUndefined(value) || Number.isNaN(Number(value))) {
        return;
      }
      if (range && (timestamp < range.min || timestamp > range.max)) {
        return;
      }
      const numericValue = Number(value);
      min = min === null || numericValue < min ? numericValue : min;
      max = max === null || numericValue > max ? numericValue : max;
      last = numericValue;
      sum += numericValue;
      count += 1;
    });
    if (count === 0) {
      return null;
    }
    return { min, max, avg: sum / count, last };
  });

// Bounds and graduations for a y axis that must show the values from `min` to `max`: round
// bounds around them, about five round steps apart (1, 2 or 5 times a power of ten), so the axis
// reads 400 / 500 / 600 rather than 400 / 496.75 / 593.5
const getNiceRange = (min, max) => {
  const roughStep = (max - min) / 5;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const normalizedStep = roughStep / magnitude;
  let step = 10 * magnitude;
  if (normalizedStep <= 1) {
    step = magnitude;
  } else if (normalizedStep <= 2) {
    step = 2 * magnitude;
  } else if (normalizedStep <= 5) {
    step = 5 * magnitude;
  }
  const niceMin = Math.floor(min / step) * step;
  const niceMax = Math.ceil(max / step) * step;
  return { min: niceMin, max: niceMax, tickAmount: Math.round((niceMax - niceMin) / step) };
};

// The first and last instant drawn by a chart: the points of a value chart are
// [timestamp, value], the segments of a binary (timeline) chart { y: [start, end] }
const getSeriesTimeRange = series => {
  let min = null;
  let max = null;
  series.forEach(oneSeries => {
    oneSeries.data.forEach(point => {
      const [start, end] = Array.isArray(point) ? [point[0], point[0]] : point.y;
      min = min === null || start < min ? start : min;
      max = max === null || end > max ? end : max;
    });
  });
  return min === null || max <= min ? null : { min, max };
};

// The decimals shown in the table of the series, per series and per column. Series of the same
// unit (`units`, one per series) share them, so their digits line up down a column: what their
// values need (2 at most), and one more for the average, which falls between the values. Series
// of another unit keep their own: a CO2 in ppm does not get the decimals of a temperature.
const countDecimals = value => {
  const hundredths = Math.round(Math.abs(value) * 100);
  if (hundredths % 100 === 0) {
    return 0;
  }
  return hundredths % 10 === 0 ? 1 : 2;
};

const getStatsDecimals = (stats, units) => {
  const decimalsByUnit = {};
  stats.forEach((oneStats, index) => {
    if (oneStats) {
      decimalsByUnit[units[index]] = Math.max(
        decimalsByUnit[units[index]] || 0,
        countDecimals(oneStats.min),
        countDecimals(oneStats.max),
        countDecimals(oneStats.last)
      );
    }
  });
  return stats.map((oneStats, index) => {
    const decimals = decimalsByUnit[units[index]] || 0;
    return { min: decimals, max: decimals, last: decimals, avg: Math.min(2, decimals + 1) };
  });
};

// The shortest range a zoom shows, whatever the chart
const MIN_ZOOM_RANGE_IN_MS = 10 * 1000;
// ... and for a value chart, in points of its densest series: closer than that, the range may
// hold no point at all, and the curve and the table have nothing left to say
const MIN_ZOOM_POINTS = 4;
// A pinch that opens back to nearly all of the period is a way out of the zoom
const FULL_ZOOM_SHARE = 0.98;

// The shortest range of the x axis a zoom may show on these series. A binary (timeline) chart is
// made of segments, not of points: a short one (a door opened for a minute) is worth zooming on.
const getMinZoomSpan = (series, fullRange) => {
  const fullSpan = fullRange.max - fullRange.min;
  const nbPoints = Math.max(0, ...series.map(oneSeries => oneSeries.data.filter(Array.isArray).length));
  if (nbPoints < 2) {
    return Math.min(fullSpan, MIN_ZOOM_RANGE_IN_MS);
  }
  const step = fullSpan / (nbPoints - 1);
  return Math.min(fullSpan, Math.max(MIN_ZOOM_RANGE_IN_MS, MIN_ZOOM_POINTS * step));
};

// A range picked on the chart (a selection of the mouse), widened around its middle when it is
// shorter than the shortest zoom, and kept inside the period then. A range long enough is
// returned as it is.
const widenZoomRange = (range, fullRange, minSpan) => {
  if (range.max - range.min >= minSpan) {
    return range;
  }
  const middle = (range.min + range.max) / 2;
  const min = Math.max(fullRange.min, Math.min(middle - minSpan / 2, fullRange.max - minSpan));
  return { min: Math.round(min), max: Math.round(min + minSpan) };
};

// The range of the x axis a pinch gives. `start` is the gesture as it began: the range shown
// then (`span`, in ms), the distance between the two fingers and the instant that was under their
// middle (`anchor`). That instant stays under the middle of the fingers (`ratio`, their position
// along the plot, 0 to 1) while they spread or close, so the same gesture zooms and pans.
// Never shorter than `minSpan`, and null once the whole period is back.
const getPinchRange = (start, distance, ratio, fullRange, minSpan) => {
  const fullSpan = fullRange.max - fullRange.min;
  const span = Math.min(fullSpan, Math.max(minSpan, (start.span * start.distance) / Math.max(1, distance)));
  if (span >= fullSpan * FULL_ZOOM_SHARE) {
    return null;
  }
  const boundedRatio = Math.min(1, Math.max(0, ratio));
  const min = Math.max(fullRange.min, Math.min(start.anchor - boundedRatio * span, fullRange.max - span));
  return { min: Math.round(min), max: Math.round(min + span) };
};

export {
  ONE_HOUR_IN_MINUTES,
  intervalByName,
  INTERVAL_LABELS,
  getIntervals,
  notNullNotUndefined,
  roundWith2DecimalIfNeeded,
  getHeaderValues,
  getPeriodKey,
  getPeriodLabel,
  getRangeLabel,
  getSeriesStats,
  getNiceRange,
  getStatsDecimals,
  getSeriesTimeRange,
  getMinZoomSpan,
  widenZoomRange,
  getPinchRange
};

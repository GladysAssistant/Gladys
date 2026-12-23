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
// reads 400 / 500 / 600 rather than 400 / 496.75 / 593.5.
// With `tickAmount`, the axis has exactly that many graduations: a second y axis must have as many
// as the first one, whose graduations the lines of the grid follow. The step is then the smallest
// round one that reaches `max` in that many steps from a round bound under `min`.
// Returns null when no round step fits (bounds that are not finite numbers): the caller leaves
// that axis to ApexCharts.
const getNiceRange = (min, max, tickAmount) => {
  if (tickAmount) {
    let magnitude = 10 ** Math.floor(Math.log10((max - min) / tickAmount));
    // a few powers of ten above the rough step always fit finite bounds
    for (let attempt = 0; attempt < 4 && Number.isFinite(magnitude) && magnitude > 0; attempt += 1) {
      const niceRange = [1, 2, 5]
        .map(factor => {
          const step = factor * magnitude;
          const niceMin = Math.floor(min / step) * step;
          return { min: niceMin, max: niceMin + step * tickAmount, tickAmount };
        })
        .find(candidate => candidate.max >= max);
      if (niceRange) {
        return niceRange;
      }
      magnitude *= 10;
    }
    return null;
  }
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

// The y axes of a value chart: one per unit, in the order the units first appear among the series
// (`units`, one per series, null for a series with no unit — which together make a unit of their
// own), each with the indexes of its series. A chart whose series all have the same unit has one.
const getUnitGroups = units => {
  const groups = [];
  units.forEach((unit, index) => {
    const groupUnit = unit || null;
    const group = groups.find(oneGroup => oneGroup.unit === groupUnit);
    if (group) {
      group.seriesIndexes.push(index);
    } else {
      groups.push({ unit: groupUnit, seriesIndexes: [index] });
    }
  });
  return groups;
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
// ... and for a value chart, in points: closer than that, the range may hold no point at all, and
// the curve and the table have nothing left to say
const MIN_ZOOM_POINTS = 4;
// A pinch that opens back to nearly all of the period is a way out of the zoom
const FULL_ZOOM_SHARE = 0.98;

// The instants of the points of a value series that hold a value, in order. A binary (timeline)
// series has none: it is made of segments.
const getPointTimes = oneSeries =>
  oneSeries.data
    .filter(point => Array.isArray(point) && notNullNotUndefined(point[1]) && !Number.isNaN(Number(point[1])))
    .map(point => point[0])
    .sort((a, b) => a - b);

// The narrowest range that holds `range` and at least `nbPoints` of these instants: the points
// that are missing are taken on the left, on the right or on both sides, whichever widens the
// least. Null when there are not that many instants.
const widenToPoints = (range, times, nbPoints) => {
  const nbBefore = times.filter(time => time < range.min).length;
  const firstAfter = times.length - times.filter(time => time > range.max).length;
  const nbMissing = nbPoints - (firstAfter - nbBefore);
  if (nbMissing <= 0) {
    return range;
  }
  let narrowest = null;
  for (let nbLeft = 0; nbLeft <= nbMissing; nbLeft += 1) {
    const nbRight = nbMissing - nbLeft;
    if (nbLeft <= nbBefore && nbRight <= times.length - firstAfter) {
      const candidate = {
        min: nbLeft > 0 ? times[nbBefore - nbLeft] : range.min,
        max: nbRight > 0 ? times[firstAfter + nbRight - 1] : range.max
      };
      if (!narrowest || candidate.max - candidate.min < narrowest.max - narrowest.min) {
        narrowest = candidate;
      }
    }
  }
  return narrowest;
};

// A range picked on the chart (a selection of the mouse, a step of a pinch), widened by the least
// it takes to have something to show: 10 seconds, and for a value chart four points of one of the
// series drawn (`series`: the ones on screen, a hidden series has no say). The points are looked
// for where they are: those of a sensor are not evenly spaced, and a range worked out from an
// average step may fall in a gap and hold none. A binary chart, made of segments, only has the
// 10 seconds. A range that is widened stays inside the period (`fullRange`). Returns null when it
// ends up being the whole period: there is no zoom left.
const fitZoomRange = (range, series, fullRange) => {
  let fitted = range;
  if (range.max - range.min < MIN_ZOOM_RANGE_IN_MS) {
    // around its middle, and shifted back inside the period when that reaches past one of its
    // ends: the chart would draw an axis longer than its data
    const middle = Math.round((range.min + range.max) / 2 - MIN_ZOOM_RANGE_IN_MS / 2);
    const min = Math.max(fullRange.min, Math.min(middle, fullRange.max - MIN_ZOOM_RANGE_IN_MS));
    fitted = { min, max: min + MIN_ZOOM_RANGE_IN_MS };
  }
  const timesBySeries = series.map(getPointTimes).filter(times => times.length > 0);
  if (timesBySeries.length > 0) {
    // a chart whose series all have fewer points shows them all
    const nbPoints = Math.min(MIN_ZOOM_POINTS, Math.max(...timesBySeries.map(times => times.length)));
    const floor = fitted;
    fitted = timesBySeries
      .map(times => widenToPoints(floor, times, nbPoints))
      .filter(candidate => candidate !== null)
      .reduce((narrowest, candidate) =>
        candidate.max - candidate.min < narrowest.max - narrowest.min ? candidate : narrowest
      );
  }
  if (fitted.min <= fullRange.min && fitted.max >= fullRange.max) {
    return null;
  }
  return fitted;
};

// The range of the x axis a pinch gives. `start` is the gesture as it began: the range shown
// then (`span`, in ms), the distance between the two fingers and the instant that was under their
// middle (`anchor`). That instant stays under the middle of the fingers (`ratio`, their position
// along the plot, 0 to 1) while they spread or close, so the same gesture zooms and pans.
// Null once the whole period is back. The caller fits the range on the points (fitZoomRange).
const getPinchRange = (start, distance, ratio, fullRange) => {
  const fullSpan = fullRange.max - fullRange.min;
  const span = Math.min(
    fullSpan,
    Math.max(MIN_ZOOM_RANGE_IN_MS, (start.span * start.distance) / Math.max(1, distance))
  );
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
  getUnitGroups,
  getStatsDecimals,
  getSeriesTimeRange,
  fitZoomRange,
  getPinchRange
};

import { Component, createRef } from 'preact';
import ApexCharts from 'apexcharts';

import fr from 'apexcharts/dist/locales/fr.json';
import en from 'apexcharts/dist/locales/en.json';
import de from 'apexcharts/dist/locales/de.json';
import es from 'apexcharts/dist/locales/es.json';

import dayjs from 'dayjs';
import localizedFormat from 'dayjs/plugin/localizedFormat';
import { getApexChartBarOptions } from './ApexChartBarOptions';
import { getApexChartAreaOptions } from './ApexChartAreaOptions';
import { getApexChartLineOptions } from './ApexChartLineOptions';
import { getApexChartStepLineOptions } from './ApexChartStepLineOptions';
import { getApexChartTimelineOptions } from './ApexChartTimelineOptions';
import { createTooltipPositioning } from './apexChartTooltipPositioning';
import { getNiceRange, getUnitGroups } from './chartUtils';
import mergeArray from '../../../utils/mergeArray';

dayjs.extend(localizedFormat);

const DEFAULT_COLORS = [
  '#316cbe',
  '#d63031',
  '#00b894',
  '#fdcb6e',
  '#6c5ce7',
  '#00cec9',
  '#e84393',
  '#e17055',
  '#636e72'
];
const DEFAULT_COLORS_NAME = ['blue', 'red', 'green', 'yellow', 'purple', 'aqua', 'pink', 'orange', 'grey'];

class ApexChartComponent extends Component {
  chartRef = createRef();
  // One instance for the life of the chart, so the tooltip positioning state
  // (cursor position, observer) survives live data re-renders
  tooltipPositioning = createTooltipPositioning();
  addDateFormatter(options) {
    let formatter;
    if (this.props.interval <= 24 * 60) {
      formatter = value => {
        return dayjs(value)
          .locale(this.props.user.language)
          .format('LLL');
      };
    } else {
      formatter = value => {
        return dayjs(value)
          .locale(this.props.user.language)
          .format('LL');
      };
    }
    // Configure tooltip with date formatter. The tooltip follows the cursor
    // so it doesn't permanently mask the curves (see community feedback)
    options.tooltip = {
      followCursor: true,
      x: {
        formatter
      }
    };
  }
  addDateFormatterRangeBar(options) {
    const createTooltipContent = (opts, startDate, endDate) => {
      const w = opts.ctx.w;
      const seriesName = w.config.series[opts.seriesIndex].name ? w.config.series[opts.seriesIndex].name : '';
      const ylabel = w.globals.seriesX[opts.seriesIndex][opts.dataPointIndex];
      const color = w.globals.colors[opts.seriesIndex];

      return `<div class="apexcharts-tooltip-rangebar">
          <div> <span class="series-name" style="color: ${color}">
            ${seriesName ? seriesName : ''}
          </span></div>
          <div> <span class="category">
            ${ylabel}: 
          </span> <span class="value start-value"></br>&nbsp;&nbsp;
              ${dictionnary.start_date}${startDate}
          </span> <span class="value end-value"></br>&nbsp;&nbsp;
              ${dictionnary.end_date}${endDate}
          </span></div>
        </div>`;
    };

    let formatter_custom;
    const dictionnary = this.props.dictionary.dashboard.boxes.chart;
    if (this.props.interval <= 24 * 60) {
      formatter_custom = opts => {
        const startDate = dayjs(opts.y1)
          .locale(this.props.user.language)
          .format('LL - LTS');
        const endDate = dayjs(opts.y2)
          .locale(this.props.user.language)
          .format('LL - LTS');

        return createTooltipContent(opts, startDate, endDate);
      };
    } else {
      formatter_custom = opts => {
        const startDate = dayjs(opts.y1)
          .locale(this.props.user.language)
          .format('LL');
        const endDate = dayjs(opts.y2)
          .locale(this.props.user.language)
          .format('LL');

        return createTooltipContent(opts, startDate, endDate);
      };
    }
    options.tooltip.custom = function(opts) {
      return formatter_custom(opts);
    };
  }
  getBarChartOptions = () => {
    const options = getApexChartBarOptions({
      displayAxes: this.props.display_axes,
      hideLegend: this.props.hide_legend,
      series: this.props.series,
      colors: mergeArray(this.props.colors, DEFAULT_COLORS),
      locales: [fr, en, de, es],
      defaultLocale: this.props.user.language,
      yAxisFormatter: this.props.y_axis_formatter,
      yAxisUnit: this.props.y_axis_unit,
      disableZoom: this.props.disable_zoom
    });
    this.addDateFormatter(options);
    // Apply custom tooltip formatters if provided
    if (this.props.tooltip_x_formatter || this.props.tooltip_y_formatter) {
      if (!options.tooltip) {
        options.tooltip = {};
      }
      if (this.props.tooltip_x_formatter) {
        options.tooltip.x = { formatter: this.props.tooltip_x_formatter };
      }
      if (this.props.tooltip_y_formatter) {
        options.tooltip.y = { formatter: this.props.tooltip_y_formatter };
      }
    }
    return options;
  };
  getAreaChartOptions = () => {
    let height;
    if (this.props.size === 'small' && !this.props.display_axes) {
      height = 40;
    } else if (this.props.size === 'big' && !this.props.display_axes) {
      height = 80;
    } else {
      height = 200 + this.props.additionalHeight;
    }
    const options = getApexChartAreaOptions({
      height,
      series: this.props.series,
      displayAxes: this.props.display_axes,
      colors: mergeArray(this.props.colors, DEFAULT_COLORS),
      locales: [fr, en, de, es],
      defaultLocale: this.props.user.language
    });
    this.addDateFormatter(options);

    return options;
  };
  getLineChartOptions = () => {
    let height;
    if (this.props.size === 'small' && !this.props.display_axes) {
      height = 40;
    } else if (this.props.size === 'big' && !this.props.display_axes) {
      height = 80;
    } else {
      height = 200 + this.props.additionalHeight;
    }
    const options = getApexChartLineOptions({
      height,
      colors: mergeArray(this.props.colors, DEFAULT_COLORS),
      displayAxes: this.props.display_axes,
      series: this.props.series,
      locales: [fr, en, de, es],
      defaultLocale: this.props.user.language
    });
    this.addDateFormatter(options);
    return options;
  };
  getStepLineChartOptions = () => {
    let height;
    if (this.props.size === 'small' && !this.props.display_axes) {
      height = 40;
    } else if (this.props.size === 'big' && !this.props.display_axes) {
      height = 80;
    } else {
      height = 200 + this.props.additionalHeight;
    }
    const options = getApexChartStepLineOptions({
      height,
      colors: mergeArray(this.props.colors, DEFAULT_COLORS),
      displayAxes: this.props.display_axes,
      series: this.props.series,
      locales: [fr, en, de, es],
      defaultLocale: this.props.user.language
    });
    this.addDateFormatter(options);
    return options;
  };
  getTimelineChartOptions = () => {
    let height;
    if (this.props.size === 'small' && !this.props.display_axes) {
      height = 40;
    } else if (this.props.size === 'big' && !this.props.display_axes) {
      height = 80;
    } else {
      // 95 is the height display of the timeline chart when there is no additional height
      height = 95 + this.props.additionalHeight;
    }
    const options = getApexChartTimelineOptions({
      height,
      colors: mergeArray(this.props.colors, DEFAULT_COLORS),
      displayAxes: this.props.display_axes,
      series: this.props.series,
      locales: [fr, en, de, es],
      defaultLocale: this.props.user.language
    });
    this.addDateFormatterRangeBar(options);
    return options;
  };
  displayChart = () => {
    let options;
    if (this.props.chart_type === 'timeline') {
      options = this.getTimelineChartOptions();
    } else if (this.props.chart_type === 'area') {
      options = this.getAreaChartOptions();
    } else if (this.props.chart_type === 'line') {
      options = this.getLineChartOptions();
    } else if (this.props.chart_type === 'stepline') {
      options = this.getStepLineChartOptions();
    } else if (this.props.chart_type === 'bar') {
      options = this.getBarChartOptions();
    } else {
      options = this.getAreaChartOptions();
    }
    // The enlarged view of a chart (ChartExpandedView) sizes the chart on its container and
    // draws its own legend, whatever the chart type. The last label of the x axis is centered
    // on the right edge of the plot: it needs room there not to be cut.
    if (this.props.fill_container) {
      options.chart.height = '100%';
      options.grid = {
        ...options.grid,
        // a mid gray the dark mode inversion leaves readable (the default light gray turns
        // into the color of the dark surface)
        borderColor: 'rgba(124, 131, 150, 0.35)',
        padding: { ...(options.grid || {}).padding, right: 20 }
      };
      // The markers of the hovered points wait at the origin of the plot with no radius, but
      // their white outline still draws a dot there — a black one in dark mode
      options.markers = { ...options.markers, strokeWidth: 0 };
    }
    if (this.props.hide_legend) {
      options.legend = { ...options.legend, show: false };
    }
    // A caller that holds the zoom (`x_range`: { min, max }, or null for the whole period) gets
    // it applied on every draw. Both bounds are always written, undefined included:
    // `updateOptions` merges into the live config, where the bounds of the last zoom would
    // otherwise stay on new data.
    if (this.props.x_range !== undefined) {
      // no zoom: the bounds the chart type gave itself (a binary chart), or none
      const { min, max } = this.props.x_range || options.xaxis;
      options.xaxis = { ...options.xaxis, min, max };
    }
    const axisOfSeries = this.props.chart_type !== 'timeline' ? this.addUnitAxes(options) : null;
    // Same for the y axis, fitted by the caller on what the zoom shows (`y_range`: bounds and
    // number of graduations, or null for the scale ApexCharts picks). A chart with one y axis per
    // unit takes one per axis, in the order of the axes (an array, null items for the scale
    // ApexCharts picks).
    if (this.props.y_range !== undefined) {
      const yRanges = [].concat(this.props.y_range || []);
      const fitAxis = (axis, yRange) => ({
        ...axis,
        min: yRange ? yRange.min : undefined,
        max: yRange ? yRange.max : undefined,
        tickAmount: yRange ? yRange.tickAmount : undefined
      });
      if (Array.isArray(options.yaxis)) {
        options.yaxis = options.yaxis.map((axis, index) => fitAxis(axis, yRanges[index]));
      } else {
        // ranges fitted per unit on a chart that kept its single axis (a name clash): the axis
        // spans all of them, so no curve leaves the zoom, or is left to ApexCharts when one unit
        // has no fitted range
        let yRange = yRanges[0];
        if (yRanges.length > 1) {
          yRange = yRanges.every(Boolean)
            ? getNiceRange(Math.min(...yRanges.map(range => range.min)), Math.max(...yRanges.map(range => range.max)))
            : null;
        }
        options.yaxis = fitAxis(options.yaxis, yRange);
      }
    }
    this.addZoomEvents(options);
    this.addHiddenSeriesEvents(options);
    this.tooltipPositioning.addToOptions(options);
    // markers a caller draws on the chart (ApexCharts `annotations`: xaxis
    // lines and points), built by the caller so the options stay generic.
    // Always assigned: `updateOptions` merges into the live config, so a
    // missing key would keep the previous markers on the instance; empty
    // arrays do replace them
    options.annotations = this.bindMarkersToAxes(this.props.annotations, axisOfSeries) || { xaxis: [], points: [] };
    if (this.chart) {
      this.chart.updateOptions(options);
    } else {
      this.chart = new ApexCharts(this.chartRef.current, options);

      this.chart.render();
    }
  };
  // Series of different units (`y_axis_units`, one per series, null for none) don't share a
  // scale: a power level from 1 to 5 drawn on the scale of a temperature around 150 is a flat
  // line. Each unit gets its own y axis, the first one on the left and the others on the right,
  // with its unit after the values. Series of the same unit share their axis, and so do the
  // series with no unit. A chart of one unit keeps its single axis, unchanged.
  // Returns the axis of each series (by series index), or null for a chart with a single axis.
  addUnitAxes(options) {
    const { y_axis_units: units, series } = this.props;
    const unitGroups = Array.isArray(units) && units.length === series.length ? getUnitGroups(units) : [];
    if (unitGroups.length < 2) {
      return null;
    }
    // ApexCharts ties an axis to its series by name: two series of different units sharing a name
    // could not be told apart, so such a chart keeps its single shared axis
    // a Map: a series named `constructor` must not find a group on the prototype
    const groupOfName = new Map();
    const nameClash = unitGroups.some((group, groupIndex) =>
      group.seriesIndexes.some(seriesIndex => {
        const { name } = series[seriesIndex];
        if (groupOfName.has(name) && groupOfName.get(name) !== groupIndex) {
          return true;
        }
        groupOfName.set(name, groupIndex);
        return false;
      })
    );
    if (nameClash) {
      return null;
    }
    const axis = options.yaxis;
    const formatter = axis.labels.formatter;
    options.yaxis = unitGroups.map((group, index) => ({
      ...axis,
      seriesName: [...new Set(group.seriesIndexes.map(seriesIndex => series[seriesIndex].name))],
      opposite: index > 0,
      labels: {
        ...axis.labels,
        formatter: value => {
          const label = formatter(value);
          return group.unit && typeof label === 'string' ? `${label} ${group.unit}` : label;
        }
      }
    }));
    // The tooltip formats its values with the formatter of the axis of the same index as the
    // series, which is not the axis of the series any more: it keeps the formatter without the
    // unit, which the name of the series already says
    options.tooltip = { ...options.tooltip, y: { formatter, ...(options.tooltip || {}).y } };
    const axisOfSeries = [];
    unitGroups.forEach((group, index) =>
      group.seriesIndexes.forEach(seriesIndex => (axisOfSeries[seriesIndex] = index))
    );
    return axisOfSeries;
  }
  // A value marker (`annotations.points`) is drawn on the scale of the first axis by default. On a
  // chart with one axis per unit, a marker sitting on a point of a series is drawn on the axis of
  // that series; any other marker keeps the first axis, as before.
  bindMarkersToAxes(annotations, axisOfSeries) {
    if (!axisOfSeries || !annotations || !Array.isArray(annotations.points) || annotations.points.length === 0) {
      return annotations;
    }
    const { series } = this.props;
    const points = annotations.points.map(point => {
      const seriesIndex = series.findIndex(oneSeries =>
        (oneSeries.data || []).some(([x, y]) => x === point.x && y === point.y)
      );
      return seriesIndex > -1 ? { ...point, yAxisIndex: axisOfSeries[seriesIndex] } : point;
    });
    return { ...annotations, points };
  }
  // Tell the parent the range of the x axis the user zoomed on, null once back on the whole period
  addZoomEvents(options) {
    if (!this.props.onZoomChange) {
      return;
    }
    // The zoom the caller holds is the selection dragged on the chart (and what the caller makes
    // of a pinch). The wheel zoom of ApexCharts is on by default and swallows the wheel: over
    // the chart, it would zoom instead of scrolling what the chart is in.
    options.chart.zoom = { ...options.chart.zoom, allowMouseWheelZoom: false };
    const existingEvents = options.chart.events || {};
    options.chart.events = {
      ...existingEvents,
      zoomed: (chartContext, config) => {
        if (typeof existingEvents.zoomed === 'function') {
          existingEvents.zoomed(chartContext, config);
        }
        const { xaxis } = config;
        const zoomed = xaxis && Number.isFinite(xaxis.min) && Number.isFinite(xaxis.max);
        this.props.onZoomChange(zoomed ? { min: xaxis.min, max: xaxis.max } : null);
      }
    };
  }
  // Tell the parent which series are hidden (collapsed through the legend) each time the
  // chart is drawn: after a legend click, after a data refresh (ApexCharts keeps the
  // collapsed series) and when the chart is (re)created (all series visible again).
  // Reading the state of the chart itself, rather than mirroring the legend clicks, keeps
  // the parent in sync whatever ApexCharts did with the click.
  addHiddenSeriesEvents(options) {
    if (!this.props.onHiddenSeriesChange) {
      return;
    }
    const reportHiddenSeries = chartContext => {
      const { collapsedSeriesIndices, ancillaryCollapsedSeriesIndices } = chartContext.w.globals;
      const hiddenSeriesIndexes = [...collapsedSeriesIndices, ...ancillaryCollapsedSeriesIndices].sort((a, b) => a - b);
      this.props.onHiddenSeriesChange(hiddenSeriesIndexes);
    };
    // Chain the handlers already registered by the chart options (e.g. the y-axis
    // styles of the timeline chart), don't replace them
    const existingEvents = options.chart.events || {};
    options.chart.events = {
      ...existingEvents,
      mounted(chartContext, config) {
        if (typeof existingEvents.mounted === 'function') {
          existingEvents.mounted(chartContext, config);
        }
        reportHiddenSeries(chartContext);
      },
      updated(chartContext, config) {
        if (typeof existingEvents.updated === 'function') {
          existingEvents.updated(chartContext, config);
        }
        reportHiddenSeries(chartContext);
      }
    };
  }
  componentDidMount() {
    this.displayChart();
  }
  componentDidUpdate(nextProps) {
    const seriesDifferent = nextProps.series !== this.props.series;
    const chartTypeDifferent = nextProps.chart_type !== this.props.chart_type;
    const displayAxesDifferent = nextProps.display_axes !== this.props.display_axes;
    const hideLegendDifferent = nextProps.hide_legend !== this.props.hide_legend;
    const intervalDifferent = nextProps.interval !== this.props.interval;
    const sizeDifferent = nextProps.size !== this.props.size;
    const additionalHeightDifferent = nextProps.additionalHeight !== this.props.additionalHeight;
    const yAxisFormatterDifferent = nextProps.y_axis_formatter !== this.props.y_axis_formatter;
    const yAxisUnitDifferent = nextProps.y_axis_unit !== this.props.y_axis_unit;
    const yAxisUnitsDifferent = nextProps.y_axis_units !== this.props.y_axis_units;
    const colorsDifferent = nextProps.colors !== this.props.colors;
    const annotationsDifferent = nextProps.annotations !== this.props.annotations;
    const fillContainerDifferent = nextProps.fill_container !== this.props.fill_container;
    const xRangeDifferent = nextProps.x_range !== this.props.x_range;
    const yRangeDifferent = nextProps.y_range !== this.props.y_range;
    if (
      seriesDifferent ||
      chartTypeDifferent ||
      displayAxesDifferent ||
      hideLegendDifferent ||
      intervalDifferent ||
      sizeDifferent ||
      additionalHeightDifferent ||
      yAxisFormatterDifferent ||
      yAxisUnitDifferent ||
      yAxisUnitsDifferent ||
      colorsDifferent ||
      annotationsDifferent ||
      fillContainerDifferent ||
      xRangeDifferent ||
      yRangeDifferent
    ) {
      this.displayChart();
    }
  }
  componentWillUnmount() {
    this.tooltipPositioning.dispose();
    if (this.chart && typeof this.chart.destroy === 'function') {
      this.chart.destroy();
    }
  }
  render() {
    return <div ref={this.chartRef} class="chart-sm" />;
  }
}

export default ApexChartComponent;

export { DEFAULT_COLORS, DEFAULT_COLORS_NAME };

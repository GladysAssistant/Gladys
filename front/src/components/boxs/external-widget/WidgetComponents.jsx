import { Component } from 'preact';
import { Text } from 'preact-i18n';
import cx from 'classnames';
import get from 'get-value';

import DeviceFeatureValueText from '../../device/DeviceFeatureValueText';
import ApexChartComponent from '../chart/ApexChartComponent';
import Modal from '../../../routes/integration/all/external-integration/components/Modal';
import { ConfigField } from '../../integration/ConfigSchemaForm';
import {
  text,
  formatNumber,
  formatDate,
  getUrlDomain,
  CHART_INTERVAL_MINUTES,
  findRefusedField
} from './widgetContentUtils';
import style from './style.css';

// semantic colors of the vocabulary -> the accent class of the theme
const COLOR_CLASSES = {
  neutral: style.colorNeutral,
  primary: style.colorPrimary,
  success: style.colorSuccess,
  warning: style.colorWarning,
  danger: style.colorDanger,
  info: style.colorInfo
};

const BADGE_COLOR_CLASSES = {
  primary: style.badgeColorPrimary,
  success: style.badgeColorSuccess,
  warning: style.badgeColorWarning,
  danger: style.badgeColorDanger,
  info: style.badgeColorInfo
};

const colorClass = color => COLOR_CLASSES[color] || '';

// --- header --------------------------------------------------------------

export const WidgetHeader = ({ components, language }) => (
  <div class={style.header}>
    {components.map(component => (
      <div class={component.variant === 'heading' ? style.heading : style.caption}>
        {text(component.text, language)}
      </div>
    ))}
  </div>
);

export const WidgetBody = ({ component, language }) => <p class={style.body}>{text(component.text, language)}</p>;

// --- tiles ---------------------------------------------------------------

// A device-bound tile shows the live value of the feature in the compact
// rendering every core widget uses (open/closed, on/off, rounded value +
// short unit); an inline tile shows the value the integration sent
const TileValue = ({ component, feature, language }) => {
  if (component.device_feature_selector) {
    if (!feature) {
      return <span class={style.tileValue}>…</span>;
    }
    return (
      <span class={style.tileValue}>
        <DeviceFeatureValueText feature={feature} />
      </span>
    );
  }
  const value =
    typeof component.value === 'number' ? formatNumber(component.value, language) : text(component.value, language);
  return (
    <span class={cx(style.tileValue, colorClass(component.color))}>
      {value}
      {component.unit && <span class={style.tileUnit}>{text(component.unit, language)}</span>}
    </span>
  );
};

// 270° arc gauge: the value between min and max, drawn in SVG so the tile
// stays light and themable (no chart library for a tile)
const GAUGE_RADIUS = 34;
const GAUGE_ARC_LENGTH = (2 * Math.PI * GAUGE_RADIUS * 270) / 360;
// inside of the arc: a circle of diameter 60 of the 88 viewBox units (the
// radius less half the stroke), less a margin of 2 all around
const GAUGE_INSIDE_DIAMETER_RATIO = 56 / 88;

// A value too wide for the inside of the arc ("1 250 W") is scaled down to fit
// it: the box of the text, corners included, stays in the inside circle, so
// its diagonal fits the diameter. It is measured, as its width depends on the
// number format of the language and on the unit, and measured again when the
// tile is resized.
class Gauge extends Component {
  state = { scale: 1 };

  componentDidMount() {
    this.fitValue();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.fitValue);
      this.resizeObserver.observe(this.base);
    }
  }

  componentDidUpdate() {
    this.fitValue();
  }

  componentWillUnmount() {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
    }
  }

  fitValue = () => {
    const { offsetWidth, offsetHeight } = this.valueElement;
    const insideDiameter = this.svgElement.getBoundingClientRect().width * GAUGE_INSIDE_DIAMETER_RATIO;
    // a gauge not laid out yet (a hidden dashboard tab) has no width: the
    // value keeps its scale instead of a scale of 0, until it is measured again
    if (insideDiameter === 0) {
      return;
    }
    const scale = Math.min(1, insideDiameter / Math.hypot(offsetWidth, offsetHeight));
    if (Math.abs(scale - this.state.scale) > 0.01) {
      this.setState({ scale });
    }
  };

  render({ component, feature, language }, { scale }) {
    const min = typeof component.min === 'number' ? component.min : get(feature, 'min', { default: 0 });
    const max = typeof component.max === 'number' ? component.max : get(feature, 'max', { default: 100 });
    const rawValue = component.device_feature_selector
      ? get(feature, 'last_value', { default: null })
      : component.value;
    const hasValue = typeof rawValue === 'number';
    const ratio = hasValue && max > min ? Math.min(1, Math.max(0, (rawValue - min) / (max - min))) : 0;
    const unit = component.device_feature_selector ? null : component.unit;
    return (
      <div class={style.gaugeBox}>
        <svg
          class={cx(style.gauge, colorClass(component.color || 'primary'))}
          viewBox="0 0 88 66"
          aria-hidden="true"
          ref={element => {
            this.svgElement = element;
          }}
        >
          <path
            class={style.gaugeTrack}
            d="M 20 62 A 34 34 0 1 1 68 62"
            stroke-dasharray={`${GAUGE_ARC_LENGTH} ${GAUGE_ARC_LENGTH}`}
          />
          <path
            class={style.gaugeArc}
            d="M 20 62 A 34 34 0 1 1 68 62"
            stroke-dasharray={`${ratio * GAUGE_ARC_LENGTH} ${GAUGE_ARC_LENGTH}`}
          />
        </svg>
        <div class={cx(style.tileValue, style.gaugeValue)} style={{ '--gauge-value-scale': scale }}>
          <span
            ref={element => {
              this.valueElement = element;
            }}
          >
            {hasValue ? formatNumber(rawValue, language) : '…'}
            {hasValue && unit && <span class={style.tileUnit}>{text(unit, language)}</span>}
          </span>
        </div>
      </div>
    );
  }
}

export const WidgetTiles = ({ components, featuresBySelector, deviceNamesBySelector, language }) => (
  <div class={style.tilesBox}>
    <div class={cx(style.tiles, style[`tilesCount${Math.min(components.length, 6)}`])}>
      {components.map(component => {
        const feature = component.device_feature_selector
          ? featuresBySelector[component.device_feature_selector]
          : null;
        const label =
          text(component.label, language) ||
          (component.device_feature_selector && deviceNamesBySelector[component.device_feature_selector]) ||
          '';
        return (
          <div class={style.tile}>
            {component.icon && component.type === 'value' && (
              <i class={cx(`fe fe-${component.icon}`, style.tileIcon, colorClass(component.color))} />
            )}
            {component.type === 'gauge' ? (
              <Gauge component={component} feature={feature} language={language} />
            ) : (
              <TileValue component={component} feature={feature} language={language} />
            )}
            {label && <span class={style.tileLabel}>{label}</span>}
          </div>
        );
      })}
    </div>
  </div>
);

// --- status list ---------------------------------------------------------

export const WidgetStatus = ({ component, language }) => (
  <ul class={style.statusList}>
    {component.items.map(item => (
      <li class={style.statusRow}>
        {item.icon ? (
          <i class={cx(`fe fe-${item.icon}`, style.statusIcon, colorClass(item.color || 'neutral'))} />
        ) : (
          <span class={cx(style.statusDot, colorClass(item.color || 'neutral'))} />
        )}
        <span class={style.statusLabel}>{text(item.label, language)}</span>
        <span class={style.statusValue}>
          {typeof item.value === 'number' ? formatNumber(item.value, language) : text(item.value, language)}
        </span>
      </li>
    ))}
  </ul>
);

// --- images --------------------------------------------------------------

// An image declared by the content, served from the Gladys origin through
// the image route of the integration. Loaded lazily: the bytes are only
// requested once the frame enters the viewport, so a poster grid below the
// fold costs nothing until it is scrolled to.
export class LazyWidgetImage extends Component {
  state = { src: null, error: false };

  componentDidMount() {
    if (typeof IntersectionObserver === 'undefined') {
      this.load();
      return;
    }
    // guarded just above: a browser without the observer loads at once
    // eslint-disable-next-line compat/compat
    this.observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        this.disconnect();
        this.load();
      }
    });
    if (this.frame) {
      this.observer.observe(this.frame);
    }
  }

  // another key: the frame empties and the new image loads; the answer of
  // the previous key, if still pending, is ignored
  imageGeneration = 0;

  reload = () => {
    this.setState({ src: null, error: false });
    this.load();
  };

  componentDidUpdate(previousProps) {
    if (previousProps.imageKey !== this.props.imageKey || previousProps.selector !== this.props.selector) {
      this.reload();
    }
  }

  componentWillUnmount() {
    this.unmounted = true;
    this.disconnect();
  }

  disconnect() {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
  }

  load = async () => {
    const { httpClient, selector, imageKey } = this.props;
    this.imageGeneration += 1;
    const generation = this.imageGeneration;
    try {
      const { image } = await httpClient.get(
        `/api/v1/external_integration/${encodeURIComponent(selector)}/image/${encodeURIComponent(imageKey)}`
      );
      if (!this.unmounted && generation === this.imageGeneration) {
        this.setState({ src: image, error: false });
      }
    } catch (e) {
      if (!this.unmounted && generation === this.imageGeneration) {
        this.setState({ error: true });
      }
    }
  };

  render({ alt, fit, className, language }, { src, error }) {
    return (
      <div
        class={cx(style.imageFrame, className)}
        ref={element => {
          this.frame = element;
        }}
      >
        {src && (
          <img
            src={src}
            alt={text(alt, language) || ''}
            class={fit === 'contain' ? style.imageContain : style.imageCover}
          />
        )}
        {!src && (
          <div class={style.imagePlaceholder}>
            <i class={`fe fe-${error ? 'image' : 'loader'}`} />
          </div>
        )}
      </div>
    );
  }
}

// --- card list -----------------------------------------------------------

const hasDetail = item => Boolean(item.description) || (item.links && item.links.length > 0);

const CardBadge = ({ badge, language }) =>
  badge ? <span class={cx(style.badge, BADGE_COLOR_CLASSES[badge.color])}>{text(badge.text, language)}</span> : null;

const CardDetail = ({ item, language, onClose }) => (
  <Modal title={text(item.title, language)} onClose={onClose}>
    <div class="card-body">
      {(item.subtitle || item.date) && (
        <div class="text-muted mb-2">
          {text(item.subtitle, language)}
          {item.subtitle && item.date ? ' · ' : ''}
          {formatDate(item.date, language)}
        </div>
      )}
      <CardBadge badge={item.badge} language={language} />
      {item.description && <p class={cx(style.detailDescription, 'mt-2')}>{text(item.description, language)}</p>}
      {(item.links || []).map(link => (
        <div>
          <a href={link.url} target="_blank" rel="noopener noreferrer">
            <i class="fe fe-external-link mr-1" />
            {text(link.label, language) || link.url}
          </a>{' '}
          <span class="text-muted small">({getUrlDomain(link.url)})</span>
        </div>
      ))}
    </div>
  </Modal>
);

export class WidgetCardList extends Component {
  state = { openItem: null };

  open = item => {
    if (hasDetail(item)) {
      this.setState({ openItem: item });
    }
  };

  close = () => {
    this.setState({ openItem: null });
  };

  render({ component, language, selector, httpClient }, { openItem }) {
    const isGrid = component.display === 'grid';
    return (
      <div>
        <div class={isGrid ? style.cardGrid : style.cardList}>
          {component.items.map(item => {
            const clickable = hasDetail(item);
            const meta = item.date ? formatDate(item.date, language) : text(item.subtitle, language);
            return (
              <button
                type="button"
                class={cx(isGrid ? style.cardGridItem : style.cardListItem, { [style.clickable]: clickable })}
                onClick={() => this.open(item)}
                disabled={!clickable}
              >
                {item.image && (
                  <LazyWidgetImage
                    httpClient={httpClient}
                    selector={selector}
                    imageKey={item.image}
                    alt={item.title}
                    fit="cover"
                    language={language}
                  />
                )}
                <div class={style.cardListText}>
                  <span class={style.cardTitle}>{text(item.title, language)}</span>
                  {meta && <span class={style.cardMeta}>{meta}</span>}
                  <CardBadge badge={item.badge} language={language} />
                </div>
              </button>
            );
          })}
        </div>
        {openItem && <CardDetail item={openItem} language={language} onClose={this.close} />}
      </div>
    );
  }
}

// --- chart ---------------------------------------------------------------

// The time span of the plotted series: the tooltip date format follows it,
// and the "now" marker is only drawn when now falls inside it
const seriesTimeRange = series => {
  let min = Infinity;
  let max = -Infinity;
  series.forEach(oneSeries => {
    oneSeries.data.forEach(([time]) => {
      min = Math.min(min, time);
      max = Math.max(max, time);
    });
  });
  return { min, max, minutes: max > min ? Math.round((max - min) / 60000) : 60 };
};

// semantic colors of the vocabulary -> the accent the chart draws with (the
// same values as the accent classes of style.css: ApexCharts needs a value)
const ANNOTATION_COLORS = {
  neutral: '#667081',
  primary: '#467fcf',
  success: '#2e8f5b',
  warning: '#f68f00',
  danger: '#d63939',
  info: '#45aaf2'
};

// A label sits centered on its marker, except near the right edge of the
// chart where it hangs to the left so it is never clipped by the card
const annotationLabel = (label, color, textAnchor = 'middle') => ({
  text: label,
  borderColor: color,
  orientation: 'horizontal',
  position: 'top',
  textAnchor,
  style: { background: color, color: '#fff', fontSize: '10px', fontWeight: 600, padding: { left: 4, right: 4 } }
});

const labelAnchor = (x, { min, max }) => (x > max - (max - min) * 0.08 ? 'end' : 'middle');

// Every vertical marker prints its label on the top edge of the chart: two
// markers close in time — the "now" line next to an event, two events of the
// same evening — printed their labels on top of each other, the first one
// hidden (community topic 11639). A label that would overlap another at the
// width the chart is drawn at goes down to the first line that has room for
// it, up to three lines: a fourth would cover the curve, and the last line is
// then shared by the labels that are left.
const LABEL_LINE_HEIGHT_PX = 18;
const MAX_LABEL_LINES = 3;
const LABEL_GAP_PX = 4;
// the y axis labels take the left of the card: the plot is that much narrower
const Y_AXIS_WIDTH_PX = 40;
// 10px semi-bold text is ~6px per character, plus the 4px side paddings
const estimateLabelWidth = labelText => labelText.length * 6 + 8;

const stackMarkerLabels = (xaxis, { min, max }, chartWidth) => {
  const plotWidth = chartWidth - Y_AXIS_WIDTH_PX;
  if (!(plotWidth > 0) || !(max > min)) {
    return;
  }
  const lineEnds = [];
  xaxis
    .filter(annotation => annotation.label)
    .map(annotation => {
      const width = estimateLabelWidth(annotation.label.text);
      const position = ((annotation.x - min) / (max - min)) * plotWidth;
      const left = annotation.label.textAnchor === 'end' ? position - width : position - width / 2;
      return { label: annotation.label, left, right: left + width };
    })
    .sort((a, b) => a.left - b.left)
    .forEach(({ label, left, right }) => {
      let line = lineEnds.findIndex(lineEnd => lineEnd + LABEL_GAP_PX <= left);
      if (line === -1) {
        line = lineEnds.length < MAX_LABEL_LINES ? lineEnds.length : lineEnds.indexOf(Math.min(...lineEnds));
      }
      lineEnds[line] = right;
      label.offsetY = line * LABEL_LINE_HEIGHT_PX;
    });
};

// The markers of the content, in the ApexCharts `annotations` shape: a time
// with a value is a dot on the curve, a time alone is a vertical line; the
// `now_marker` is a dashed line at the current time, when the series spans it.
// `chartWidth` is the width the chart is drawn at, which places the labels
// of the vertical lines (stackMarkerLabels).
const buildAnnotations = (component, series, language, nowLabel, chartWidth) => {
  const xaxis = [];
  const points = [];
  const range = seriesTimeRange(series);
  (component.annotations || []).forEach(annotation => {
    const x = new Date(annotation.t).getTime();
    const color = ANNOTATION_COLORS[annotation.color] || ANNOTATION_COLORS.neutral;
    const label = text(annotation.label, language);
    if (typeof annotation.value === 'number') {
      points.push({
        x,
        y: annotation.value,
        marker: { size: 4, fillColor: '#fff', strokeColor: color, strokeWidth: 2 },
        ...(label ? { label: annotationLabel(label, color, labelAnchor(x, range)) } : {})
      });
    } else {
      xaxis.push({
        x,
        borderColor: color,
        strokeDashArray: 0,
        ...(label ? { label: annotationLabel(label, color, labelAnchor(x, range)) } : {})
      });
    }
  });
  if (component.now_marker) {
    const now = Date.now();
    const { min, max } = range;
    // a series that ends "now" was produced a few minutes before it renders:
    // now sits just past its last point, and is drawn there rather than off
    // the chart; a forecast entirely in the future has no "now" to draw
    const tolerance = Math.max((max - min) * 0.05, 5 * 60 * 1000);
    if (now >= min - tolerance && now <= max + tolerance) {
      const x = Math.min(Math.max(now, min), max);
      xaxis.push({
        x,
        borderColor: ANNOTATION_COLORS.neutral,
        strokeDashArray: 4,
        ...(nowLabel ? { label: annotationLabel(nowLabel, ANNOTATION_COLORS.neutral, labelAnchor(x, range)) } : {})
      });
    }
  }
  if (xaxis.length === 0 && points.length === 0) {
    return undefined;
  }
  stackMarkerLabels(xaxis, range, chartWidth);
  return { xaxis, points };
};

// the line each marker label sits on: annotations rebuilt for a new width
// only replace the chart's when a label actually moved
const labelLinesKey = annotations =>
  annotations ? annotations.xaxis.map(annotation => (annotation.label ? annotation.label.offsetY : '')).join() : '';

export class WidgetChart extends Component {
  state = { series: null };

  // one generation per content: a history load started for a previous
  // content never replaces the current curve, nor writes after unmount
  seriesGeneration = 0;

  componentDidMount() {
    this.observeWidth();
    this.loadSeries();
  }

  componentDidUpdate(previousProps) {
    this.observeWidth();
    if (previousProps.component !== this.props.component) {
      this.loadSeries();
    }
  }

  componentWillUnmount() {
    this.unmounted = true;
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
    }
  }

  // The labels of the markers are placed for the width the chart is drawn
  // at, which changes with the card: a rotated tablet, the rail toggled
  observeWidth = () => {
    if (typeof ResizeObserver === 'undefined' || !this.base || this.base === this.observedElement) {
      return;
    }
    if (!this.resizeObserver) {
      this.resizeObserver = new ResizeObserver(this.onResize);
    } else if (this.observedElement) {
      this.resizeObserver.unobserve(this.observedElement);
    }
    this.observedElement = this.base;
    this.resizeObserver.observe(this.base);
  };

  onResize = () => {
    const { series, annotations } = this.state;
    if (this.unmounted || !series || !annotations) {
      return;
    }
    const resizedAnnotations = this.annotationsFor(series);
    if (labelLinesKey(resizedAnnotations) !== labelLinesKey(annotations)) {
      this.setState({ annotations: resizedAnnotations });
    }
  };

  annotationsFor = series => {
    const { component, language, dictionary } = this.props;
    const nowLabel = get(dictionary, 'dashboard.boxes.external-widget.now');
    return buildAnnotations(component, series, language, nowLabel, this.base ? this.base.clientWidth : 0);
  };

  // series and markers are built once per content (and the markers again
  // when a new width moves a label): ApexCharts redraws on a new reference,
  // so the state keeps one for the life of the content
  // `units`: one per series, for the device features only (inline series share the unit of the
  // component): features of different units get one y axis per unit, like in the chart box
  setSeries = (series, interval, units) => {
    this.setState({ series, interval, units, annotations: this.annotationsFor(series) });
  };

  loadSeries = async () => {
    const { component, httpClient, language, deviceNamesBySelector, dictionary } = this.props;
    this.seriesGeneration += 1;
    const generation = this.seriesGeneration;
    if (component.series) {
      const series = component.series.map((oneSeries, index) => ({
        name: text(oneSeries.name, language) || `${index + 1}`,
        data: oneSeries.points.map(point => [new Date(point.t).getTime(), point.v])
      }));
      this.setSeries(series, seriesTimeRange(series).minutes);
      return;
    }
    // live device features: the history the core already keeps, with the
    // chart box's own aggregation defaults for the declared interval
    const interval = CHART_INTERVAL_MINUTES[component.interval] || CHART_INTERVAL_MINUTES['last-day'];
    try {
      const data = await httpClient.get('/api/v1/device_feature/aggregated_states', {
        interval,
        max_states: 100,
        device_features: component.device_feature_selectors.join(',')
      });
      if (this.unmounted || generation !== this.seriesGeneration) {
        return;
      }
      this.setSeries(
        data.map((oneFeature, index) => ({
          name:
            get(oneFeature, 'deviceFeature.name') ||
            deviceNamesBySelector[component.device_feature_selectors[index]] ||
            `${index + 1}`,
          data: (oneFeature.values || []).map(point => [new Date(point.created_at).getTime(), point.value])
        })),
        interval,
        data.map(oneFeature => {
          const unit = get(oneFeature, 'deviceFeature.unit');
          return unit ? get(dictionary, `deviceFeatureUnitShort.${unit}`) || unit : null;
        })
      );
    } catch (e) {
      console.error(e);
      if (!this.unmounted && generation === this.seriesGeneration) {
        this.setState({ series: [], annotations: undefined });
      }
    }
  };

  render({ component, language, user, dictionary }, { series, interval, units, annotations }) {
    if (!series) {
      return <div class={style.skeleton} />;
    }
    const isEmpty = series.every(oneSeries => oneSeries.data.length === 0);
    return (
      <div>
        {component.title && <div class={cx(style.caption, 'mb-1')}>{text(component.title, language)}</div>}
        {isEmpty ? (
          <div class="text-muted small" role="status">
            <Text id="dashboard.boxes.external-widget.emptyChart" />
          </div>
        ) : (
          <ApexChartComponent
            series={series}
            interval={interval}
            user={user}
            size="small"
            chart_type={component.chart_type}
            display_axes
            additionalHeight={0}
            annotations={annotations}
            dictionary={dictionary}
            y_axis_unit={component.unit ? text(component.unit, language) : undefined}
            y_axis_units={units}
          />
        )}
      </div>
    );
  }
}

// --- buttons -------------------------------------------------------------

export const WidgetButtons = ({
  components,
  featuresBySelector,
  pending,
  openFormIndex,
  onAction,
  onDeviceFeature,
  language
}) => (
  <div class={style.buttons}>
    {components.map((component, index) => {
      const icon = component.icon;
      const label = text(component.label, language);
      const buttonClass = cx(style.button, {
        [style.buttonPrimary]: component.style === 'primary',
        [style.buttonDanger]: component.style === 'danger'
      });
      if (component.link) {
        return (
          <a href={component.link.url} target="_blank" rel="noopener noreferrer" class={buttonClass}>
            <span class={style.buttonIcon}>
              <i class={`fe fe-${icon || 'external-link'}`} />
            </span>
            <span class={style.buttonLabel}>{label}</span>
            <span class={style.buttonDomain}>({getUrlDomain(component.link.url)})</span>
          </a>
        );
      }
      if (component.device_feature_selector) {
        const feature = featuresBySelector[component.device_feature_selector];
        const active = Boolean(feature) && feature.last_value === component.value;
        return (
          <button
            type="button"
            class={cx(buttonClass, { [style.buttonActive]: active })}
            disabled={pending[index] || !feature}
            onClick={() => onDeviceFeature(component, index)}
          >
            <span class={style.buttonIcon}>
              <i class={`fe fe-${pending[index] ? 'loader' : icon || 'zap'}`} />
            </span>
            <span class={style.buttonLabel}>{label}</span>
          </button>
        );
      }
      // a button declaring `fields` toggles its form instead of posting
      const hasForm = Boolean(component.action.fields);
      return (
        <button
          type="button"
          class={cx(buttonClass, { [style.buttonOpen]: hasForm && openFormIndex === index })}
          disabled={pending[index]}
          onClick={() => onAction(component, index)}
          aria-expanded={hasForm ? String(openFormIndex === index) : undefined}
          data-cy={`external-widget-action-${component.action.key}`}
        >
          <span class={style.buttonIcon}>
            <i class={`fe fe-${pending[index] ? 'loader' : icon || 'play'}`} />
          </span>
          <span class={style.buttonLabel}>{label}</span>
        </button>
      );
    })}
  </div>
);

// --- action form ---------------------------------------------------------

// The form behind a widget action button (spec section 7): opened by a tap,
// never shown on the card at rest, rendered by the config_schema engine and
// pre-filled with the defaults the integration put in the content. The core
// validates the values against the same declaration: its 422 outlines the
// refused field and names it by its label — the core's own wording is not
// meant for the user.
export const WidgetActionForm = ({
  component,
  values,
  error,
  pending,
  idPrefix,
  language,
  onChange,
  onSubmit,
  onCancel
}) => {
  const { fields } = component.action;
  const refusedField = error ? findRefusedField(fields, error) : null;
  return (
    <form class={style.actionForm} onSubmit={onSubmit} data-cy={`external-widget-action-form-${component.action.key}`}>
      <div class={style.actionFormTitle}>
        <i class={`fe fe-${component.icon || 'play'}`} />
        <span>{text(component.label, language)}</span>
      </div>
      {fields.map(field => (
        <div key={field.key} class={cx({ [style.actionFormFieldRefused]: refusedField === field })}>
          <ConfigField
            field={field}
            language={language}
            values={values}
            configuredSecrets={[]}
            touchedSecrets={{}}
            updateConfigValue={onChange}
            idPrefix={idPrefix}
          />
        </div>
      ))}
      {error && (
        <div class="text-danger small" role="alert" data-cy="external-widget-action-form-error">
          {refusedField ? (
            <Text
              id="dashboard.boxes.external-widget.actionFormInvalidField"
              fields={{ label: text(refusedField.label, language) || refusedField.key }}
            />
          ) : (
            <Text id="dashboard.boxes.external-widget.actionFormInvalid" />
          )}
        </div>
      )}
      <div class={style.actionFormButtons}>
        <button type="button" class="btn btn-secondary" onClick={onCancel} disabled={pending}>
          <Text id="dashboard.boxes.external-widget.actionFormClose" />
        </button>
        <button type="submit" class={cx('btn btn-primary', { 'btn-loading': pending })} disabled={pending}>
          <Text id="dashboard.boxes.external-widget.actionFormSend" />
        </button>
      </div>
    </form>
  );
};

import { Component } from 'preact';
import { connect } from 'unistore/preact';
import { Text } from 'preact-i18n';
import get from 'get-value';

import { WEBSOCKET_MESSAGE_TYPES } from '../../../../../server/utils/constants';
import { DeviceFeatureCategoriesIcon } from '../../../utils/consts';
import DeviceFeatureValueText from '../../device/DeviceFeatureValueText';
import { getGalleryNightUrl, getGalleryRatio, getGalleryUrl } from './gallery';
import style from './style.css';

// The night image follows the sun at the box's house: its elevation is read
// again every 10 minutes, so the swap lags sunset or sunrise by that much at most.
const SUN_REFRESH_INTERVAL_MS = 10 * 60 * 1000;

export const resolveHouseViewImage = async (httpClient, imageRef) => {
  if (!imageRef) {
    return null;
  }
  const [kind, id] = imageRef.split(':');
  if (kind === 'gallery') {
    return getGalleryUrl(id) || null;
  }
  if (kind === 'asset') {
    const asset = await httpClient.get(`/api/v1/dashboard_asset/${id}`);
    return `data:${asset}`;
  }
  return null;
};

// The uploaded night image, else the night drawing of a gallery day image.
// Never throws: a night image that fails to load (deleted asset) leaves the
// box on its day image instead of hiding it.
export const resolveHouseViewNightImage = async (httpClient, box) => {
  try {
    return box.image_night ? await resolveHouseViewImage(httpClient, box.image_night) : getGalleryNightUrl(box.image);
  } catch (e) {
    console.error(e);
    return null;
  }
};

export const getPinIcon = (pin, feature) => {
  if (pin.icon) {
    return pin.icon;
  }
  if (feature) {
    const icon = get(DeviceFeatureCategoriesIcon, `${feature.category}.${feature.type}`);
    if (icon) {
      return icon;
    }
  }
  return 'activity';
};

class HouseViewBox extends Component {
  sunRequestId = 0;

  refreshData = async () => {
    try {
      const imageRef = this.props.box.image;
      const imageUrl = await resolveHouseViewImage(this.props.httpClient, imageRef);
      // The image width/height ratio drives the stretched-tile sizing (see
      // style.css). Gallery illustrations are viewBox-only SVGs — an <img>
      // reports no natural size for them — so their ratio is declared in
      // gallery.js; an uploaded photo's ratio is measured on load instead.
      const [kind, id] = (imageRef || '').split(':');
      const imageRatio = kind === 'gallery' ? getGalleryRatio(id) : null;
      this.setState({ imageUrl, imageRatio, error: false });
    } catch (e) {
      console.error(e);
      this.setState({ error: true });
    }
    await this.getPinFeatures();
  };

  // The night image loads on its own, and only with the night mode on: a slow
  // night asset never holds back the day image or the pins.
  refreshNightImage = async () => {
    const { box } = this.props;
    const nightImageUrl = box.night_mode ? await resolveHouseViewNightImage(this.props.httpClient, box) : null;
    this.setState({ nightImageUrl });
  };

  // Night when the sun is below the horizon at the house. With the night mode
  // off, without a night image or a house, or when the sun cannot be read, the
  // day image stays.
  refreshSunState = async () => {
    // A sun answer for an earlier house or night mode must not land after the
    // box changed (same request id guard as the sun box).
    this.sunRequestId += 1;
    const { sunRequestId } = this;
    const { box } = this.props;
    const hasNightImage = box.image_night || getGalleryNightUrl(box.image);
    if (!box.night_mode || !hasNightImage || !box.house) {
      this.setState({ night: false });
      return;
    }
    try {
      const sunState = await this.props.httpClient.get(`/api/v1/house/${box.house}/sun`);
      if (sunRequestId === this.sunRequestId) {
        this.setState({ night: sunState.elevation < 0 });
      }
    } catch (e) {
      console.error(e);
      if (sunRequestId === this.sunRequestId) {
        this.setState({ night: false });
      }
    }
  };

  handleImageLoad = event => {
    const { naturalWidth, naturalHeight } = event.target;
    if (!this.state.imageRatio && naturalWidth > 0 && naturalHeight > 0) {
      this.setState({ imageRatio: naturalWidth / naturalHeight });
    }
  };

  getPinFeatures = async () => {
    const pins = this.props.box.pins || [];
    if (pins.length === 0) {
      return;
    }
    try {
      const devices = await this.props.httpClient.get('/api/v1/device', {
        device_feature_selectors: pins.map(pin => pin.device_feature).join(',')
      });
      const featuresBySelector = {};
      devices.forEach(device => {
        device.features.forEach(feature => {
          featuresBySelector[feature.selector] = feature;
        });
      });
      this.setState({ featuresBySelector });
    } catch (e) {
      console.error(e);
    }
  };

  updateDeviceStateWebsocket = payload => {
    const { featuresBySelector } = this.state;
    if (!featuresBySelector || !featuresBySelector[payload.device_feature_selector]) {
      return;
    }
    this.setState({
      featuresBySelector: {
        ...featuresBySelector,
        [payload.device_feature_selector]: {
          ...featuresBySelector[payload.device_feature_selector],
          last_value: payload.last_value,
          last_value_changed: payload.last_value_changed
        }
      }
    });
  };

  componentDidMount() {
    this.refreshData();
    this.refreshNightImage();
    this.refreshSunState();
    this.sunInterval = setInterval(this.refreshSunState, SUN_REFRESH_INTERVAL_MS);
    this.props.session.dispatcher.addListener(
      WEBSOCKET_MESSAGE_TYPES.DEVICE.NEW_STATE,
      this.updateDeviceStateWebsocket
    );
  }

  componentDidUpdate(previousProps) {
    const { box } = this.props;
    if (previousProps.box.image !== box.image || previousProps.box.pins !== box.pins) {
      this.refreshData();
    }
    if (
      previousProps.box.image !== box.image ||
      previousProps.box.image_night !== box.image_night ||
      previousProps.box.night_mode !== box.night_mode
    ) {
      this.refreshNightImage();
    }
    if (
      previousProps.box.house !== box.house ||
      previousProps.box.image !== box.image ||
      previousProps.box.image_night !== box.image_night ||
      previousProps.box.night_mode !== box.night_mode
    ) {
      this.refreshSunState();
    }
  }

  componentWillUnmount() {
    clearInterval(this.sunInterval);
    this.sunRequestId += 1;
    this.props.session.dispatcher.removeListener(
      WEBSOCKET_MESSAGE_TYPES.DEVICE.NEW_STATE,
      this.updateDeviceStateWebsocket
    );
  }

  render(props, { imageUrl, nightImageUrl, night, imageRatio, featuresBySelector, error }) {
    const boxTitle = props.box.name;
    // night_mode is checked again here: a sun answer still in flight when the
    // night mode is turned off must not bring the night image back
    const shownImageUrl = night && props.box.night_mode && nightImageUrl ? nightImageUrl : imageUrl;
    const pins = props.box.pins || [];
    return (
      <div class="card">
        {boxTitle && (
          <div class="card-header">
            <h3 class="card-title">{boxTitle}</h3>
          </div>
        )}
        <div class={`card-body p-3 ${style.cardBody}`}>
          {error && (
            <div class="alert alert-warning mb-0">
              <Text id="dashboard.boxes.house-view.error" />
            </div>
          )}
          {!error && !imageUrl && (
            <div class="text-muted text-center py-4">
              <Text id="dashboard.boxes.house-view.noImage" />
            </div>
          )}
          {!error && shownImageUrl && (
            <div class={style.imageWrapper} style={imageRatio ? `--hv-ratio: ${imageRatio}` : undefined}>
              <img class={style.image} src={shownImageUrl} alt={boxTitle || ''} onLoad={this.handleImageLoad} />
              {pins.map(pin => {
                const feature = featuresBySelector && featuresBySelector[pin.device_feature];
                return (
                  <div class={style.pin} style={`left: ${pin.x_pct}%; top: ${pin.y_pct}%;`}>
                    <span class={style.pinIcon}>
                      <i class={`fe fe-${getPinIcon(pin, feature)}`} />
                    </span>
                    {pin.label && <span class={style.pinLabel}>{pin.label}</span>}
                    <span class={style.pinValue}>
                      <DeviceFeatureValueText feature={feature} />
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }
}

export default connect('httpClient,session', {})(HouseViewBox);

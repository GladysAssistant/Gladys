import { Component } from 'preact';
import { connect } from 'unistore/preact';
import { Text, Localizer } from 'preact-i18n';
import cx from 'classnames';
import update from 'immutability-helper';

import BaseEditBox from '../baseEditBox';
import SelectDeviceFeature from '../../device/SelectDeviceFeature';
import { HOUSE_VIEW_GALLERY } from './gallery';
import { resolveHouseViewImage, resolveHouseViewNightImage } from './HouseViewBox';
import { prepareImageUpload } from '../../../utils/downscaleImage';
import { startPinDrag, percentFromPointer, clampPercent } from './pinDrag';
import { DASHBOARD_BOX_MAX_ITEMS } from '../../../../../server/utils/constants';
import style from './style.css';

// The server refuses a box holding more pins than this: the editor stops
// placing pins at the cap and says so, instead of failing on save.
const MAX_PINS = DASHBOARD_BOX_MAX_ITEMS.HOUSE_VIEW_PINS;

// Keyboard nudge on a focused pin: one percent per key press, a tenth with
// shift for the last bit of precision.
const KEYBOARD_STEP_PCT = 1;
const KEYBOARD_FINE_STEP_PCT = 0.1;
const KEYBOARD_MOVES = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 }
};

class EditHouseViewBox extends Component {
  updateName = e => {
    this.props.updateBoxConfig(this.props.x, this.props.y, { name: e.target.value });
  };

  // The night mode config to merge in: `enabled`, with the first house when the
  // box has none, since the night image needs a house for its sun.
  nightModeConfig = enabled => {
    const config = { night_mode: enabled };
    if (enabled && !this.props.box.house) {
      if (this.state.houses) {
        if (this.state.houses.length > 0) {
          config.house = this.state.houses[0].selector;
        }
      } else {
        // houses not loaded yet: getHouses picks the first one when they arrive
        this.houseDefaultPending = true;
      }
    }
    return config;
  };

  // A new box (no image yet) starts with the night mode on. A box saved
  // before the night mode existed keeps it off until the user turns it on.
  withDefaultNightMode = config =>
    this.props.box.image === undefined && this.props.box.night_mode === undefined
      ? { ...this.nightModeConfig(true), ...config }
      : config;

  selectGalleryImage = key => {
    this.props.updateBoxConfig(this.props.x, this.props.y, this.withDefaultNightMode({ image: `gallery:${key}` }));
  };

  // `field` is the box key the uploaded asset goes to: `image` or `image_night`.
  uploadImage = async (field, e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) {
      return;
    }
    this.setState({ uploading: field, uploadError: null });
    try {
      const { contentType, data } = await prepareImageUpload(file);
      const { id } = await this.props.httpClient.post(`/api/v1/dashboard_asset/${this.props.homeDashboard.selector}`, {
        content_type: contentType,
        data
      });
      // the editor closed during the upload: its coordinates may now hold another box
      if (this.unmounted) {
        return;
      }
      const config = { [field]: `asset:${id}` };
      this.props.updateBoxConfig(
        this.props.x,
        this.props.y,
        field === 'image' ? this.withDefaultNightMode(config) : config
      );
    } catch (err) {
      console.error(err);
      this.setState({ uploadError: field });
    }
    this.setState({ uploading: null });
  };

  // Turning the night mode off keeps the night image, so turning it back on
  // restores it.
  toggleNightMode = e => {
    this.props.updateBoxConfig(this.props.x, this.props.y, this.nightModeConfig(e.target.checked));
  };

  removeNightImage = () => {
    this.props.updateBoxConfig(this.props.x, this.props.y, { image_night: undefined });
  };

  updateHouse = e => {
    // the empty option clears the house: an empty string fails the box validation
    this.houseDefaultPending = false;
    this.props.updateBoxConfig(this.props.x, this.props.y, { house: e.target.value || undefined });
  };

  getHouses = async () => {
    try {
      const houses = await this.props.httpClient.get('/api/v1/house');
      this.setState({ houses });
      // the night mode was turned on in this editor before the houses arrived:
      // give it its house now, unless the editor closed or a house was picked meanwhile
      if (this.houseDefaultPending && !this.unmounted && !this.props.box.house && houses.length > 0) {
        this.props.updateBoxConfig(this.props.x, this.props.y, { house: houses[0].selector });
      }
      this.houseDefaultPending = false;
    } catch (e) {
      console.error(e);
    }
  };

  refreshImagePreview = async () => {
    try {
      const imageUrl = await resolveHouseViewImage(this.props.httpClient, this.props.box.image);
      this.setState({ imageUrl });
    } catch (e) {
      console.error(e);
    }
  };

  // loaded on its own, and only with the night mode on: a slow night asset
  // never holds back the day preview and its controls
  refreshNightPreview = async () => {
    const { box } = this.props;
    const nightImageUrl = box.night_mode ? await resolveHouseViewNightImage(this.props.httpClient, box) : null;
    this.setState({ nightImageUrl });
  };

  addPinOnImage = e => {
    const pins = this.props.box.pins || [];
    if (pins.length >= MAX_PINS) {
      return;
    }
    const position = percentFromPointer(e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY);
    this.props.updateBoxConfig(this.props.x, this.props.y, {
      pins: [...pins, { ...position, device_feature: undefined }]
    });
  };

  attachImage = element => {
    this.imageElement = element;
  };

  // the image and its pin markers: the surface a drag lives on
  attachImageWrapper = element => {
    this.imageWrapperElement = element;
  };

  getImageRect = () => (this.imageElement ? this.imageElement.getBoundingClientRect() : null);

  getSurface = () => this.imageWrapperElement || null;

  // Dragging a pin marker on the image moves it: no more remove & place again.
  onPinPointerDown = (index, e) => {
    startPinDrag(e, {
      draggingClass: style.editPinNumberDragging,
      getImageRect: this.getImageRect,
      getSurface: this.getSurface,
      onMove: (marker, position) => {
        marker.style.left = `${position.x_pct}%`;
        marker.style.top = `${position.y_pct}%`;
      },
      onDrop: position => this.updatePin(index, position),
      onCancel: marker => {
        const pin = this.props.box.pins[index];
        marker.style.left = `${pin.x_pct}%`;
        marker.style.top = `${pin.y_pct}%`;
      }
    });
  };

  // A focused pin also moves with the arrow keys — precise, and the only way
  // to move one without a pointer.
  movePinWithKeyboard = (index, e) => {
    const move = KEYBOARD_MOVES[e.key];
    if (!move) {
      return;
    }
    e.preventDefault();
    const step = e.shiftKey ? KEYBOARD_FINE_STEP_PCT : KEYBOARD_STEP_PCT;
    const pin = this.props.box.pins[index];
    this.updatePin(index, {
      x_pct: clampPercent(pin.x_pct + move.x * step),
      y_pct: clampPercent(pin.y_pct + move.y * step)
    });
  };

  updatePin = (index, data) => {
    const newPins = update(this.props.box.pins, { [index]: { $merge: data } });
    this.props.updateBoxConfig(this.props.x, this.props.y, { pins: newPins });
  };

  removePin = index => {
    const newPins = update(this.props.box.pins, { $splice: [[index, 1]] });
    this.props.updateBoxConfig(this.props.x, this.props.y, { pins: newPins });
  };

  componentDidMount() {
    this.refreshImagePreview();
    this.refreshNightPreview();
    this.getHouses();
  }

  componentWillUnmount() {
    this.unmounted = true;
  }

  componentDidUpdate(previousProps) {
    const { box } = this.props;
    if (previousProps.box.image !== box.image) {
      this.refreshImagePreview();
    }
    if (
      previousProps.box.image !== box.image ||
      previousProps.box.image_night !== box.image_night ||
      previousProps.box.night_mode !== box.night_mode
    ) {
      this.refreshNightPreview();
    }
  }

  render(props, { imageUrl, nightImageUrl, houses, uploading, uploadError }) {
    const selectedImage = props.box.image || '';
    const nightHouse = houses && houses.find(house => house.selector === props.box.house);
    const isMissing = value => value === null || value === undefined;
    const nightHouseHasNoCoordinates =
      nightHouse && (isMissing(nightHouse.latitude) || isMissing(nightHouse.longitude));
    const pins = props.box.pins || [];
    const maxPinsReached = pins.length >= MAX_PINS;
    return (
      <BaseEditBox {...props} titleKey="dashboard.boxTitle.house-view">
        <div class="form-group">
          <label class="form-label">
            <Text id="dashboard.boxes.house-view.editNameLabel" />
          </label>
          <Localizer>
            <input
              type="text"
              class="form-control"
              placeholder={<Text id="dashboard.boxes.house-view.editNamePlaceholder" />}
              value={props.box.name}
              onInput={this.updateName}
            />
          </Localizer>
        </div>
        <div class="form-group">
          <label class="form-label">
            <Text id="dashboard.boxes.house-view.editGalleryLabel" />
          </label>
          <div class={style.galleryGrid}>
            {HOUSE_VIEW_GALLERY.map(galleryEntry => (
              <div
                class={cx(style.galleryItem, {
                  [style.galleryItemSelected]: selectedImage === `gallery:${galleryEntry.key}`
                })}
                onClick={() => this.selectGalleryImage(galleryEntry.key)}
              >
                <div class={style.galleryImage}>
                  <img src={galleryEntry.url} alt={galleryEntry.key} />
                  {props.box.night_mode && <img class={style.galleryNight} src={galleryEntry.nightUrl} alt="" />}
                </div>
              </div>
            ))}
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">
            <Text id="dashboard.boxes.house-view.editUploadLabel" />
          </label>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            class="form-control"
            onChange={e => this.uploadImage('image', e)}
          />
          {uploading === 'image' && (
            <small class="d-block mt-1">
              <Text id="dashboard.boxes.house-view.uploading" />
            </small>
          )}
          {uploadError === 'image' && (
            <div class="alert alert-danger mt-2">
              <Text id="dashboard.boxes.house-view.uploadError" />
            </div>
          )}
        </div>
        {imageUrl && (
          <div class="form-group">
            <label class="form-label">
              <Text id="dashboard.boxes.house-view.editNightLabel" />
            </label>
            <label class="custom-switch d-block">
              <input
                type="checkbox"
                class="custom-switch-input"
                checked={props.box.night_mode}
                onClick={this.toggleNightMode}
              />
              <span class="custom-switch-indicator" />
              <span class="custom-switch-description">
                <Text id="dashboard.boxes.house-view.editNightToggle" />
              </span>
            </label>
          </div>
        )}
        {imageUrl && props.box.night_mode && (
          <div class="form-group">
            <small class="d-block mb-2">
              <Text id="dashboard.boxes.house-view.editNightDescription" />
            </small>
            {nightImageUrl && (
              <div class="d-flex align-items-center mb-2">
                <img class={style.nightPreview} src={nightImageUrl} alt="" />
                {props.box.image_night && (
                  <button class="btn btn-sm btn-outline-danger ml-3" onClick={this.removeNightImage}>
                    <Text id="dashboard.boxes.house-view.editNightRemove" />
                  </button>
                )}
              </div>
            )}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              class="form-control"
              onChange={e => this.uploadImage('image_night', e)}
            />
            {uploading === 'image_night' && (
              <small class="d-block mt-1">
                <Text id="dashboard.boxes.house-view.uploading" />
              </small>
            )}
            {uploadError === 'image_night' && (
              <div class="alert alert-danger mt-2">
                <Text id="dashboard.boxes.house-view.uploadError" />
              </div>
            )}
            {houses && (
              <div class="mt-3">
                <label class="form-label">
                  <Text id="dashboard.boxes.house-view.editNightHouseLabel" />
                </label>
                <select class="form-control" onChange={this.updateHouse}>
                  <option value="" selected={!props.box.house}>
                    -------
                  </option>
                  {houses.map(house => (
                    <option key={house.selector} selected={house.selector === props.box.house} value={house.selector}>
                      {house.name}
                    </option>
                  ))}
                </select>
                {nightHouseHasNoCoordinates && (
                  <div class="alert alert-warning mt-2 mb-0">
                    <Text id="dashboard.boxes.house-view.nightHouseHasNoCoordinates" />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {imageUrl && (
          <div class="form-group">
            <label class="form-label">
              <Text id="dashboard.boxes.house-view.editPinsLabel" />
            </label>
            <small class="d-block mb-2">
              <Text id="dashboard.boxes.house-view.editPinsDescription" />
            </small>
            <div class={style.imageWrapper} ref={this.attachImageWrapper}>
              <img
                class={cx(style.image, style.editImage, { [style.editImageFull]: maxPinsReached })}
                src={imageUrl}
                alt=""
                ref={this.attachImage}
                onClick={this.addPinOnImage}
              />
              {pins.map((pin, index) => (
                <Localizer>
                  <span
                    class={style.editPinNumber}
                    style={`left: ${pin.x_pct}%; top: ${pin.y_pct}%;`}
                    role="button"
                    tabIndex="0"
                    title={<Text id="dashboard.boxes.house-view.editPinMoveHelp" />}
                    aria-label={<Text id="dashboard.boxes.house-view.editPinLabel" fields={{ index: index + 1 }} />}
                    onPointerDown={e => this.onPinPointerDown(index, e)}
                    onKeyDown={e => this.movePinWithKeyboard(index, e)}
                  >
                    {index + 1}
                  </span>
                </Localizer>
              ))}
            </div>
            {maxPinsReached && (
              <div class="alert alert-info mt-2 mb-0">
                <Text id="dashboard.boxes.house-view.maxPinsReached" fields={{ max: MAX_PINS }} />
              </div>
            )}
            {pins.map((pin, index) => (
              <div class="card p-3 mt-2 mb-0">
                <div class="d-flex justify-content-between align-items-center mb-2">
                  <strong>
                    <Text id="dashboard.boxes.house-view.editPinLabel" fields={{ index: index + 1 }} />
                  </strong>
                  <button class="btn btn-sm btn-outline-danger" onClick={() => this.removePin(index)}>
                    <i class="fe fe-trash" />
                  </button>
                </div>
                <div class="form-group">
                  <label class="form-label">
                    <Text id="dashboard.boxes.house-view.editPinFeatureLabel" />
                  </label>
                  <SelectDeviceFeature
                    value={pin.device_feature}
                    onDeviceFeatureChange={feature =>
                      this.updatePin(index, { device_feature: feature ? feature.selector : undefined })
                    }
                  />
                </div>
                <div class="form-group mb-0">
                  <label class="form-label">
                    <Text id="dashboard.boxes.house-view.editPinLabelLabel" />
                  </label>
                  <Localizer>
                    <input
                      type="text"
                      class="form-control"
                      placeholder={<Text id="dashboard.boxes.house-view.editPinLabelPlaceholder" />}
                      value={pin.label}
                      onInput={e => this.updatePin(index, { label: e.target.value })}
                    />
                  </Localizer>
                </div>
              </div>
            ))}
          </div>
        )}
      </BaseEditBox>
    );
  }
}

export default connect('httpClient', {})(EditHouseViewBox);

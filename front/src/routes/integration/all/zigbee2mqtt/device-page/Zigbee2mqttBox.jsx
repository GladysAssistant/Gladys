import { Text, Localizer, MarkupText } from 'preact-i18n';
import { Component } from 'preact';
import cx from 'classnames';
import { Link } from 'preact-router/match';
import get from 'get-value';

import { RequestStatus } from '../../../../../utils/consts';
import { getZ2mDeviceUrl } from '../utils/getZ2mUrl';
import style from './style.css';
import { DEVICE_FEATURE_CATEGORIES } from '../../../../../../../server/utils/constants';
import DeviceFeatures from '../../../../../components/device/view/DeviceFeatures';
import BatteryLevelFeature from '../../../../../components/device/view/BatteryLevelFeature';
import logoZigbee2mqtt from '../../../../../assets/integrations/logos/logo_zigbee2mqtt.png';
import DeleteDeviceButton from '../../../../../components/device/DeleteDeviceButton';
import RelativeTime from '../../../../../components/device/RelativeTime';
import { kitStyle, MobilePill, MobileNotice } from '../../../../../components/mobile';
import { MobileDeviceItem, BatteryPill } from '../../../../../components/integration/mobile';
import { DEVICE_HEALTH } from '../utils/deviceHealth';

// How a device that is gone or silent shows (docs/specs/mobile-pages/integration-devices.md, E)
const HEALTH_DISPLAY = {
  [DEVICE_HEALTH.MISSING]: { tone: 'danger', icon: 'x-circle', notice: 'missingNotice' },
  [DEVICE_HEALTH.SILENT]: { tone: 'danger', icon: 'wifi-off', notice: 'silentNotice' },
  [DEVICE_HEALTH.SILENT_REMOTE]: { tone: 'warning', icon: 'wifi-off', notice: 'silentRemoteNotice' }
};

const HealthLabel = ({ health, language }) =>
  health.status === DEVICE_HEALTH.MISSING ? (
    <Text id="integration.zigbee2mqtt.device.health.missingPill" />
  ) : (
    <span>
      <Text id="integration.zigbee2mqtt.device.health.lastSeenPill" />{' '}
      <RelativeTime datetime={health.lastSeen} language={language} futureDisabled />
    </span>
  );

const HealthNoticeText = ({ health }) => (
  <Text id={`integration.zigbee2mqtt.device.health.${HEALTH_DISPLAY[health.status].notice}`} />
);

const HealthPill = ({ health, language }) => (
  <MobilePill tone={HEALTH_DISPLAY[health.status].tone} data-cy="z2m-device-health">
    <i class={`fe fe-${HEALTH_DISPLAY[health.status].icon}`} aria-hidden="true" />
    <HealthLabel health={health} language={language} />
  </MobilePill>
);

const HealthNotice = ({ health }) => (
  <MobileNotice
    tone={HEALTH_DISPLAY[health.status].tone}
    icon={HEALTH_DISPLAY[health.status].tone === 'danger' ? 'alert-circle' : 'alert-triangle'}
    data-cy="z2m-device-health-notice"
  >
    <HealthNoticeText health={health} />
  </MobileNotice>
);

// On a wider screen: a tag in the header of the card, before the battery, and the notice at the top of its body
const HealthTag = ({ health, language, spaced }) => (
  <div class={cx('tag', `tag-${HEALTH_DISPLAY[health.status].tone}`, { 'mr-2': spaced })} data-cy="z2m-device-health">
    <HealthLabel health={health} language={language} />
    <span class="tag-addon">
      <i class={`fe fe-${HEALTH_DISPLAY[health.status].icon}`} />
    </span>
  </div>
);

class Zigbee2mqttBox extends Component {
  updateName = e => {
    this.props.updateDeviceField(this.props.deviceIndex, 'name', e.target.value);
  };

  updateRoom = e => {
    this.props.updateDeviceField(this.props.deviceIndex, 'room_id', e.target.value);
  };

  updateModel = e => {
    const selectedModel = e.target.value;
    const params = (this.props.device.params || []).slice();
    const model = params.find(p => p.name === 'model');

    if (model) {
      model.value = selectedModel;
    } else {
      params.push({
        name: 'model',
        value: selectedModel
      });
    }

    this.props.updateDeviceField(this.props.deviceIndex, 'model', selectedModel);
    this.props.updateDeviceField(this.props.deviceIndex, 'params', params);
    //    this.props.updateDeviceField(this.props.deviceIndex, 'features', models[selectedModel]);
  };

  // resolves to false when the device could not be saved (the phone sheet then stays open)
  saveDevice = async () => {
    this.setState({
      loading: true
    });
    let saved = true;
    try {
      await this.props.saveDevice(this.props.deviceIndex);
      this.setState({
        saveError: null
      });
    } catch (e) {
      this.setState({
        saveError: RequestStatus.Error
      });
      saved = false;
    }
    this.setState({
      loading: false
    });
    return saved;
  };

  // resolves to false when the device could not be deleted
  deleteDevice = async () => {
    this.setState({
      loading: true,
      tooMuchStatesError: false,
      statesNumber: undefined,
      deleteError: undefined
    });
    let deleted = true;
    try {
      await this.props.deleteDevice(this.props.deviceIndex);
    } catch (e) {
      deleted = false;
      const status = get(e, 'response.status');
      const dataMessage = get(e, 'response.data.message');
      if (status === 400 && dataMessage && dataMessage.includes('Too much states')) {
        const statesNumber = new Intl.NumberFormat().format(dataMessage.split(' ')[0]);
        this.setState({ tooMuchStatesError: true, statesNumber });
      } else {
        this.setState({
          deleteError: RequestStatus.Error
        });
      }
    }
    this.setState({
      loading: false
    });
    return deleted;
  };

  getDeviceProperty = () => {
    if (!this.props.device.features) {
      return {};
    }
    const batteryLevelDeviceFeature = this.props.device.features.find(
      deviceFeature => deviceFeature.category === DEVICE_FEATURE_CATEGORIES.BATTERY
    );
    const batteryLevel = get(batteryLevelDeviceFeature, 'last_value');

    return {
      batteryLevel
    };
  };

  render(props, { loading, saveError, deleteError, tooMuchStatesError, statesNumber }) {
    const { batteryLevel } = this.getDeviceProperty();
    const { health } = props;

    // On a phone: a row and its sheet, fed by the handlers of the card
    // (docs/specs/mobile-pages/integration-devices.md)
    if (props.isMobile) {
      const pills =
        health || batteryLevel
          ? [
              health && <HealthPill health={health} language={props.language} />,
              batteryLevel && <BatteryPill level={batteryLevel} />
            ]
          : null;
      return (
        <MobileDeviceItem
          device={props.device}
          houses={props.houses}
          iconTone={health ? HEALTH_DISPLAY[health.status].tone : undefined}
          pills={pills}
          notices={health && <HealthNotice health={health} />}
          onNameChange={this.updateName}
          onRoomChange={this.updateRoom}
          namePlaceholderId="integration.zigbee2mqtt.namePlaceholder"
          details={[
            {
              label: <Text id="integration.zigbee2mqtt.ieeeAddressLabel" />,
              value: props.device.ieee_address,
              mono: true
            }
          ]}
          onSave={this.saveDevice}
          saveError={saveError && <Text id="integration.zigbee2mqtt.saveError" />}
          actions={[
            {
              label: <Text id="integration.zigbee2mqtt.device.editButton" />,
              icon: 'edit-2',
              href: `/dashboard/integration/device/zigbee2mqtt/edit/${props.device.selector}`,
              dataCy: 'z2m-device-edit'
            }
          ]}
          onDelete={this.deleteDevice}
          deleteError={
            tooMuchStatesError ? (
              <MarkupText id="device.tooMuchStatesToDelete" fields={{ count: statesNumber }} />
            ) : null
          }
          dataCy="z2m-device-row"
        >
          {props.z2mUrl && props.device.ieee_address && (
            <a
              href={getZ2mDeviceUrl(props.z2mUrl, props.device.ieee_address)}
              target="_blank"
              rel="noopener noreferrer"
              class={kitStyle.linkButton}
              data-cy="z2m-device-open-in-z2m"
            >
              <img src={logoZigbee2mqtt} alt="" class={style.z2mDeviceLinkLogo} />
              <Text id="integration.zigbee2mqtt.openInZ2mButton" />
            </a>
          )}
        </MobileDeviceItem>
      );
    }

    return (
      <div class="col-md-6">
        <div class="card">
          <div class="card-header">
            {props.device.name}{' '}
            {(health || batteryLevel) && (
              <div class="page-options d-flex">
                {health && <HealthTag health={health} language={props.language} spaced={Boolean(batteryLevel)} />}
                {batteryLevel && <BatteryLevelFeature batteryLevel={batteryLevel} />}
              </div>
            )}
          </div>
          <div
            class={cx('dimmer', {
              active: loading
            })}
          >
            <div class="loader" />
            <div class="dimmer-content">
              <div class="card-body">
                {health && (
                  <div class={`alert alert-${HEALTH_DISPLAY[health.status].tone}`} data-cy="z2m-device-health-notice">
                    <HealthNoticeText health={health} />
                  </div>
                )}
                {saveError && (
                  <div class="alert alert-danger">
                    <Text id="integration.zigbee2mqtt.saveError" />
                  </div>
                )}
                {deleteError && (
                  <div class="alert alert-danger">
                    <Text id="mobileDeviceList.deleteError" />
                  </div>
                )}
                {tooMuchStatesError && (
                  <div class="alert alert-warning">
                    <MarkupText id="device.tooMuchStatesToDelete" fields={{ count: statesNumber }} />
                  </div>
                )}
                <div class="form-group">
                  <label class="form-label" for={`name_${props.deviceIndex}`}>
                    <Text id="integration.zigbee2mqtt.nameLabel" />
                  </label>
                  <Localizer>
                    <input
                      id={`name_${props.deviceIndex}`}
                      type="text"
                      value={props.device.name}
                      onInput={this.updateName}
                      class="form-control"
                      placeholder={<Text id="integration.zigbee2mqtt.namePlaceholder" />}
                    />
                  </Localizer>
                </div>

                <div class="form-group">
                  <label class="form-label" for={`room_${props.deviceIndex}`}>
                    <Text id="integration.zigbee2mqtt.roomLabel" />
                  </label>
                  <select onChange={this.updateRoom} class="form-control" id={`room_${props.deviceIndex}`}>
                    <option value="">
                      <Text id="global.emptySelectOption" />
                    </option>
                    {props.houses &&
                      props.houses.map(house => (
                        <optgroup label={house.name}>
                          {house.rooms.map(room => (
                            <option selected={room.id === props.device.room_id} value={room.id}>
                              {room.name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                  </select>
                </div>

                {props.device.ieee_address && (
                  <div class="form-group">
                    <label class="form-label" for={`ieee_${props.deviceIndex}`}>
                      <Text id="integration.zigbee2mqtt.ieeeAddressLabel" />
                    </label>
                    <input
                      id={`ieee_${props.deviceIndex}`}
                      type="text"
                      class="form-control"
                      value={props.device.ieee_address}
                      readOnly
                    />
                    {props.z2mUrl && (
                      <a
                        href={getZ2mDeviceUrl(props.z2mUrl, props.device.ieee_address)}
                        target="_blank"
                        rel="noopener noreferrer"
                        class={`${style.z2mDeviceLink} mt-2 text-muted`}
                      >
                        <img src={logoZigbee2mqtt} alt="Zigbee2mqtt" class={style.z2mDeviceLinkLogo} />
                        <Text id="integration.zigbee2mqtt.openInZ2mButton" />
                      </a>
                    )}
                  </div>
                )}

                <div class="form-group">
                  <label class="form-label">
                    <Text id="integration.zigbee2mqtt.featuresLabel" />
                  </label>
                  <DeviceFeatures features={props.device.features} />
                </div>

                <div class={style.z2mActionButtons}>
                  <button onClick={this.saveDevice} class="btn btn-success flex-fill">
                    <Text id="integration.zigbee2mqtt.saveButton" />
                  </button>
                  <DeleteDeviceButton
                    device={props.device}
                    onDelete={this.deleteDevice}
                    class="btn btn-danger flex-fill"
                  >
                    <Text id="integration.zigbee2mqtt.deleteButton" />
                  </DeleteDeviceButton>
                  <Link
                    href={`/dashboard/integration/device/zigbee2mqtt/edit/${props.device.selector}`}
                    class="flex-fill"
                  >
                    <button class="btn btn-primary w-100">
                      <Text id="integration.zigbee2mqtt.device.editButton" />
                    </button>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
}

export default Zigbee2mqttBox;

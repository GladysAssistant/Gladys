import { Component } from 'preact';
import { connect } from 'unistore/preact';
import { MarkupText } from 'preact-i18n';
import actions from './actions';
import XiaomiLayout from './XiaomiLayout';
import DevicePanel from './DevicePanel';
import DeviceAdditionClosed from '../../../../components/integration/DeviceAdditionClosed';

class XiaomiPage extends Component {
  componentWillMount() {
    this.props.getHouses();
    this.props.getXiaomiDevices();
  }

  render(props, {}) {
    return (
      <XiaomiLayout user={props.user}>
        {props.xiaomiDevices && props.xiaomiDevices.length ? <DevicePanel {...props} /> : <div />}
        {/* deprecated integration: no new device can be added (docs/specs/device-migration.md) */}
        <DeviceAdditionClosed integration="xiaomi">
          <p class="text-muted mb-0">
            <MarkupText id="integration.xiaomi.deviceAdditionClosed" />
          </p>
        </DeviceAdditionClosed>
      </XiaomiLayout>
    );
  }
}

export default connect(
  'user,session,xiaomiDevices,houses,getXiaomiDevicesStatus,xiaomiDeviceSearch,getXiaomiDeviceOrderDir',
  actions
)(XiaomiPage);

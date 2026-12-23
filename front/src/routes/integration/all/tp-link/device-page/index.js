import { Component } from 'preact';
import { connect } from 'unistore/preact';
import actions from './actions';
import TpLinkPage from '../TpLinkPage';
import DevicePage from './DevicePage';
import DeviceAdditionClosed from '../../../../../components/integration/DeviceAdditionClosed';

class TpLinkDevicePage extends Component {
  componentWillMount() {
    this.props.getTpLinkDevices();
    this.props.getHouses();
    this.props.getIntegrationByName('tp-link');
  }

  render(props, {}) {
    return (
      <TpLinkPage user={props.user}>
        {props.tpLinkDevices && props.tpLinkDevices.length ? <DevicePage {...props} /> : <div />}
        {/* deprecated integration: no new device can be added (docs/specs/device-migration.md) */}
        <DeviceAdditionClosed integration="tpLink" />
      </TpLinkPage>
    );
  }
}

export default connect(
  'session,user,tpLinkDevices,houses,getTpLinkDevicesStatus,getTpLinkDeviceOrderDir,tpLinkDeviceSearch',
  actions
)(TpLinkDevicePage);

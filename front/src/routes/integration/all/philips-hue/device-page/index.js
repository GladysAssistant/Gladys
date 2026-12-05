import { Component } from 'preact';
import { connect } from 'unistore/preact';
import actions from './actions';
import PhilipsHuePage from '../PhilipsHuePage';
import DevicePage from './DevicePage';
import DeviceAdditionClosed from '../../../../../components/integration/DeviceAdditionClosed';

class PhilipsHueDevicePage extends Component {
  componentWillMount() {
    this.props.getPhilipsHueDevices();
    this.props.getHouses();
    this.props.getIntegrationByName('philips-hue');
  }

  render(props, {}) {
    return (
      <PhilipsHuePage user={props.user}>
        {props.philipsHueDevices && props.philipsHueDevices.length ? <DevicePage {...props} /> : <div />}
        {/* deprecated integration: no new device can be added (docs/specs/device-migration.md) */}
        <DeviceAdditionClosed integration="philipsHue" />
      </PhilipsHuePage>
    );
  }
}

export default connect(
  'session,user,philipsHueDevices,houses,getPhilipsHueDevicesStatus,philipsHueDeviceSearch,getPhilipsHueDeviceOrderDir',
  actions
)(PhilipsHueDevicePage);

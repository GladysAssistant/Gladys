import { connect } from 'unistore/preact';
import MELCloudPage from '../MELCloudPage';
import DeviceAdditionClosed from '../../../../../components/integration/DeviceAdditionClosed';

// Deprecated integration: no new device can be added here any more, the tab
// says so and links to the replacement (docs/specs/device-migration.md)
const MELCloudDiscoverPage = props => (
  <MELCloudPage user={props.user}>
    <DeviceAdditionClosed integration="melcloud" />
  </MELCloudPage>
);

export default connect('user', {})(MELCloudDiscoverPage);

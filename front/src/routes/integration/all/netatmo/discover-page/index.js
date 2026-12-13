import { connect } from 'unistore/preact';
import NetatmoPage from '../NetatmoPage';
import DeviceAdditionClosed from '../../../../../components/integration/DeviceAdditionClosed';

// Deprecated integration: no new device can be added here any more, the tab
// says so and links to the replacement (docs/specs/device-migration.md)
const NetatmoDiscoverPage = props => (
  <NetatmoPage user={props.user}>
    <DeviceAdditionClosed integration="netatmo" />
  </NetatmoPage>
);

export default connect('user', {})(NetatmoDiscoverPage);

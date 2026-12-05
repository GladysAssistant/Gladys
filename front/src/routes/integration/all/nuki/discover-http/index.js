import { connect } from 'unistore/preact';
import NukiPage from '../NukiPage';
import DeviceAdditionClosed from '../../../../../components/integration/DeviceAdditionClosed';

// Deprecated integration: no new device can be added here any more, the tab
// says so and links to the replacement (docs/specs/device-migration.md)
const NukiHttpDiscoverPage = props => (
  <NukiPage user={props.user}>
    <DeviceAdditionClosed integration="nuki" />
  </NukiPage>
);

export default connect('user', {})(NukiHttpDiscoverPage);

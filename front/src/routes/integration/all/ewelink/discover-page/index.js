import { connect } from 'unistore/preact';
import EweLinkPage from '../EweLinkPage';
import DeviceAdditionClosed from '../../../../../components/integration/DeviceAdditionClosed';

// Deprecated integration: no new device can be added here any more, the tab
// says so and links to the replacement (docs/specs/device-migration.md)
const EweLinkDiscoverPage = props => (
  <EweLinkPage user={props.user}>
    <DeviceAdditionClosed integration="eWeLink" />
  </EweLinkPage>
);

export default connect('user', {})(EweLinkDiscoverPage);

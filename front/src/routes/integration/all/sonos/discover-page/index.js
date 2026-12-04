import { connect } from 'unistore/preact';
import SonosPage from '../SonosPage';
import DeviceAdditionClosed from '../../../../../components/integration/DeviceAdditionClosed';

// Deprecated integration: no new device can be added here any more, the tab
// says so and links to the replacement (docs/specs/device-migration.md)
const SonosDiscoverPage = props => (
  <SonosPage user={props.user}>
    <DeviceAdditionClosed integration="sonos" />
  </SonosPage>
);

export default connect('user', {})(SonosDiscoverPage);

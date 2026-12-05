import { connect } from 'unistore/preact';
import BroadlinkPage from '../BroadlinkPage';
import DeviceAdditionClosed from '../../../../../components/integration/DeviceAdditionClosed';

// Deprecated integration: no new device can be added here any more, the tab
// says so and links to the replacement (docs/specs/device-migration.md)
const BroadlinkPeripheralPage = props => (
  <BroadlinkPage user={props.user}>
    <DeviceAdditionClosed integration="broadlink" />
  </BroadlinkPage>
);

export default connect('user', {})(BroadlinkPeripheralPage);

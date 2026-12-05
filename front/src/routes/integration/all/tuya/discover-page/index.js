import { connect } from 'unistore/preact';
import TuyaPage from '../TuyaPage';
import DeviceAdditionClosed from '../../../../../components/integration/DeviceAdditionClosed';

// Deprecated integration: no new device can be added here any more, the tab
// says so and links to the replacement (docs/specs/device-migration.md)
const TuyaDiscoverPage = props => (
  <TuyaPage user={props.user}>
    <DeviceAdditionClosed integration="tuya" />
  </TuyaPage>
);

export default connect('user', {})(TuyaDiscoverPage);

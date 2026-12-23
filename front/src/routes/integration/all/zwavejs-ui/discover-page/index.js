import { connect } from 'unistore/preact';
import ZwaveJSUIPage from '../ZwaveJSUIPage';
import DeviceAdditionClosed from '../../../../../components/integration/DeviceAdditionClosed';

// Deprecated integration: no new device can be added here any more, the tab
// says so and links to the replacement (docs/specs/device-migration.md)
const ZwaveJSUIDiscoverPage = props => (
  <ZwaveJSUIPage user={props.user}>
    <DeviceAdditionClosed integration="zwavejs-ui" />
  </ZwaveJSUIPage>
);

export default connect('user', {})(ZwaveJSUIDiscoverPage);

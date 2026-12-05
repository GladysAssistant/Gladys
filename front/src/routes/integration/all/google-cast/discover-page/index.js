import { connect } from 'unistore/preact';
import GoogleCastPage from '../GoogleCastPage';
import DeviceAdditionClosed from '../../../../../components/integration/DeviceAdditionClosed';

// Deprecated integration: no new device can be added here any more, the tab
// says so and links to the replacement (docs/specs/device-migration.md)
const GoogleCastDiscoverPage = props => (
  <GoogleCastPage user={props.user}>
    <DeviceAdditionClosed integration="google-cast" />
  </GoogleCastPage>
);

export default connect('user', {})(GoogleCastDiscoverPage);

import { connect } from 'unistore/preact';
import TasmotaPage from '../TasmotaPage';
import DeviceAdditionClosed from '../../../../../components/integration/DeviceAdditionClosed';

// Deprecated integration: no new device can be added here any more, the tab
// says so and links to the replacement (docs/specs/device-migration.md)
const TasmotaMqttDiscoverPage = props => (
  <TasmotaPage user={props.user}>
    <DeviceAdditionClosed integration="tasmota" />
  </TasmotaPage>
);

export default connect('user', {})(TasmotaMqttDiscoverPage);

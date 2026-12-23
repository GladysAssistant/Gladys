import { Text } from 'preact-i18n';
import { Link } from 'preact-router/match';

import { integrations } from '../../config/integrations';

// Deprecated native integrations no longer accept new devices: every device
// added there would have to be migrated before the removal of the
// integration. This card takes the place of their discovery screens (the
// devices already created, their edition and the "Migrate" button keep
// working). When the catalog entry names its replacement (`replacedBy`), the
// card links to its install page; otherwise `children` say where to add the
// devices instead (Xiaomi: Zigbee2MQTT or Matter).
const DeviceAdditionClosed = ({ integration: integrationKey, children }) => {
  const integration = integrations.find(candidate => candidate.key === integrationKey) || {};
  const storeSlug = integration.replacedBy;
  return (
    <div class="card" data-cy="device-addition-closed">
      <div class="card-body text-center py-6">
        <div class="display-6 text-muted mb-3">
          <i class="fe fe-lock" />
        </div>
        <h3 class="mb-3">
          <Text id="integration.deviceAdditionClosed.title" />
        </h3>
        <p class="text-muted mb-4">
          <Text id="integration.deviceAdditionClosed.description" />
        </p>
        {storeSlug && (
          <div>
            <p class="text-muted mb-4">
              <Text id="integration.deviceAdditionClosed.replacement" />
            </p>
            <Link href={`/dashboard/integration/device/external-install/${storeSlug}`} class="btn btn-primary">
              <i class="fe fe-download mr-2" />
              <Text id="integration.deprecationWarning.installButton" />
            </Link>
          </div>
        )}
        {!storeSlug && children}
      </div>
    </div>
  );
};

export default DeviceAdditionClosed;

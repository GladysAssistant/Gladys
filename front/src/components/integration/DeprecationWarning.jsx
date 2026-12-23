import { connect } from 'unistore/preact';
import { Text, MarkupText } from 'preact-i18n';
import { Link } from 'preact-router/match';
import get from 'get-value';

import { integrations } from '../../config/integrations';
import DocsLink from '../../routes/integration/all/external-integration/components/DocsLink';
import { getGithubRepoUrl } from '../../routes/integration/all/external-integration/utils';

// Built-in integrations replaced by community external integrations (Tuya,
// MELCloud, Telegram, Netatmo...): they are no longer meant to be used, so
// the page of the native integration pushes the user to the replacement —
// a link to its install page and to its documentation, read from the
// `replacedBy` store slug of the catalog entry (config/integrations/*.json).
// `migrateDevices` entries also point to the "Migrate" button of their
// device boxes. `children` adds integration-specific migration steps.
const DeprecationWarning = ({ integration: integrationKey, user, httpClient, children }) => {
  const integration = integrations.find(candidate => candidate.key === integrationKey) || {};
  const storeSlug = integration.replacedBy;
  const language = get(user, 'language') || 'en';
  return (
    <div class="alert alert-danger">
      <h4 class="alert-title">
        <i class="fe fe-alert-triangle mr-2" />
        <Text id="integration.deprecationWarning.title" />
      </h4>
      <p class="mb-2">
        <MarkupText id="integration.deprecationWarning.description" />
      </p>
      {integration.migrateDevices && (
        <p class="mb-2">
          <MarkupText id="integration.deprecationWarning.migrateDevices" />
        </p>
      )}
      {children}
      {storeSlug && (
        <div class="d-flex flex-wrap align-items-center mt-3">
          <Link href={`/dashboard/integration/device/external-install/${storeSlug}`} class="btn btn-primary mr-4 mb-2">
            <i class="fe fe-download mr-2" />
            <Text id="integration.deprecationWarning.installButton" />
          </Link>
          <span class="mb-2">
            <DocsLink
              docsUrl={getGithubRepoUrl(storeSlug)}
              storeSlug={storeSlug}
              lang={language}
              httpClient={httpClient}
              labelId="integration.deprecationWarning.documentationLink"
              linkClass="alert-link"
            />
          </span>
        </div>
      )}
    </div>
  );
};

export default connect('user,httpClient')(DeprecationWarning);

import { Text, MarkupText } from 'preact-i18n';
import { Component } from 'preact';
import { RequestStatus } from '../../../../utils/consts';
import { connect } from 'unistore/preact';
import cx from 'classnames';
import get from 'get-value';
import MatterPage from './MatterPage';
import MatterNodeList from './MatterNodeList';
import MatterNodeSheet from './MatterNodeSheet';
import MatterExpertTree from './MatterExpertTree';
import { MobileSwitch } from '../../../../components/mobile';
import withIntlAsProp from '../../../../utils/withIntlAsProp';
import { MATTER_WEBSOCKET_MESSAGE_TYPES } from '../../../../../../server/services/matter/utils/constants';
import { applyNodeStatusToNodes, createStatusEventsTracker, getNodeDisplayName } from './matterUtils';

// The expert mode (the endpoint and cluster tree) is a convenience of this browser only
const EXPERT_MODE_STORAGE_KEY = 'matter-settings-expert-mode';

const readExpertMode = () => {
  try {
    return window.localStorage.getItem(EXPERT_MODE_STORAGE_KEY) === 'true';
  } catch (e) {
    return false;
  }
};

const saveExpertMode = expertMode => {
  try {
    window.localStorage.setItem(EXPERT_MODE_STORAGE_KEY, String(expertMode));
  } catch (e) {
    // private window or blocked storage: the mode is only kept for this visit
  }
};

// Gladys errors are JSON objects carrying `error` or `code`. An HTML error page from a proxy (ex: 504),
// or a Gladys Plus transport error (`error_code`: the instance did not answer) also come with a
// `response`, but they do not mean that Gladys refused the request.
const isAnswerFromGladys = e => {
  const data = e.response && e.response.data;
  return Boolean(data && typeof data === 'object' && !data.error_code && (data.error || data.code));
};

// a node list loaded without its Gladys devices (or by an older server) shows "no linked devices"
const getLinkedGladysDevices = node => node.gladys_devices || [];

const DecommissionFeedback = ({ feedback, onDismiss }) => {
  const dismissButton = <button type="button" class="close" onClick={onDismiss} />;
  if (feedback.status === 'error') {
    return (
      <div class="alert alert-danger alert-dismissible">
        {dismissButton}
        <Text id="integration.matter.settings.decommission.error" fields={{ name: feedback.name }} />
        {feedback.message && (
          <div>
            <small>{feedback.message}</small>
          </div>
        )}
      </div>
    );
  }
  if (feedback.status === 'noResponse') {
    return (
      <div class="alert alert-warning alert-dismissible">
        {dismissButton}
        <Text id="integration.matter.settings.decommission.noResponse" fields={{ name: feedback.name }} />
      </div>
    );
  }
  return (
    <>
      <div class="alert alert-success alert-dismissible">
        {dismissButton}
        <Text id="integration.matter.settings.decommission.success" fields={{ name: feedback.name }} />
        {feedback.deletedDevices.length > 0 && (
          <span>
            {' '}
            <Text
              id="integration.matter.settings.decommission.devicesDeleted"
              plural={feedback.deletedDevices.length}
              fields={{ count: feedback.deletedDevices.length }}
            />
          </span>
        )}
      </div>
      {feedback.forced && (
        <div class="alert alert-warning">
          <Text id="integration.matter.settings.decommission.forcedWarning" fields={{ name: feedback.name }} />
        </div>
      )}
      {feedback.failedDevices.length > 0 && (
        <div class="alert alert-warning">
          <MarkupText
            id="integration.matter.settings.decommission.devicesNotDeleted"
            fields={{ name: feedback.name }}
          />
          <ul class="mb-0">
            {feedback.failedDevices.map(device => (
              <li key={device.selector}>{device.name}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
};

class MatterSettingsPage extends Component {
  constructor(props) {
    super(props);
    this.decommissionsInProgress = new Set();
    // the status messages received while the nodes are requested win over the answer
    this.statusEvents = createStatusEventsTracker();
    this.state = {
      matterEnabled: null,
      loading: true,
      saving: false,
      error: null,
      nodes: [],
      loadingNodes: true,
      decommissioningNodes: {},
      // the node whose sheet is open
      selectedNodeId: null,
      expertMode: readExpertMode(),
      // outcome of each decommission, by node id: several nodes can be decommissioned at the same time
      decommissionFeedbacks: {},
      collapsedDevices: {},
      visibleKeys: {},
      showConfirmReset: false,
      resetting: false,
      resetError: null
    };
  }

  componentDidMount() {
    this.init();
    this.props.session.dispatcher.addListener(
      MATTER_WEBSOCKET_MESSAGE_TYPES.NODE_STATUS_CHANGED,
      this.handleNodeStatusChanged
    );
  }

  componentWillUnmount() {
    this.props.session.dispatcher.removeListener(
      MATTER_WEBSOCKET_MESSAGE_TYPES.NODE_STATUS_CHANGED,
      this.handleNodeStatusChanged
    );
  }

  // the status of a node, live: the list and the open sheet follow it
  handleNodeStatusChanged = payload => {
    this.statusEvents.record(payload);
    this.setState(prevState => ({ nodes: applyNodeStatusToNodes(prevState.nodes, payload) }));
  };

  getNodeName = node => getNodeDisplayName(node, get(this.props, 'intl.dictionary'));

  init = async () => {
    await this.setState({ loading: true });
    await this.loadConfiguration();
    if (this.state.matterEnabled) {
      await this.loadNodes();
    }
    await this.setState({ loading: false });
  };

  loadConfiguration = async () => {
    try {
      const { value: matterEnabled } = await this.props.httpClient.get(
        '/api/v1/service/matter/variable/MATTER_ENABLED'
      );
      await this.setState({
        matterEnabled: matterEnabled === 'true'
      });
    } catch (e) {
      console.error(e);
      await this.setState({
        matterEnabled: false
      });
    }
    try {
      const { has_ipv6: hasIpv6, ipv6_interfaces: ipv6Interfaces } = await this.props.httpClient.get(
        '/api/v1/service/matter/ipv6'
      );
      await this.setState({
        hasIpv6,
        ipv6Interfaces
      });
    } catch (e) {
      console.error(e);
      this.setState({ error: RequestStatus.Error });
    }
  };

  // GET requests already in flight are shared by the HTTP clients: a reload asked while one runs
  // could get an answer prepared before the change that asked for it (ex: a decommission which just
  // ended). The reloads are therefore chained, and one more runs if one was asked in the meantime.
  loadNodes = () => {
    if (this.loadingNodesPromise) {
      this.nodesReloadRequested = true;
      return this.loadingNodesPromise;
    }
    this.loadingNodesPromise = (async () => {
      try {
        do {
          this.nodesReloadRequested = false;
          await this.fetchNodes();
        } while (this.nodesReloadRequested);
      } finally {
        this.loadingNodesPromise = null;
      }
    })();
    return this.loadingNodesPromise;
  };

  fetchNodes = async () => {
    this.setState({ loadingNodes: true });
    try {
      const query = { with_gladys_devices: true };
      // the endpoint and cluster tree is only read in expert mode
      if (this.state.expertMode) {
        query.with_clusters = true;
      }
      const { result, events } = await this.statusEvents.during(() =>
        this.props.httpClient.get('/api/v1/service/matter/node', query)
      );
      const nodes = events.reduce(applyNodeStatusToNodes, result);

      // Initialize all devices as collapsed
      const collapsedDevices = {};
      nodes.forEach(node => {
        (node.devices || []).forEach(device => {
          const deviceKey = `${node.node_id}-${device.number}`;
          collapsedDevices[deviceKey] = true;
        });
      });

      this.setState({
        nodes,
        loadingNodes: false,
        collapsedDevices
      });
    } catch (e) {
      console.error(e);
      this.setState({ loadingNodes: false });
    }
  };

  disableMatter = async () => {
    this.setState({ saving: true });
    try {
      await this.props.httpClient.post('/api/v1/service/matter/variable/MATTER_ENABLED', {
        value: 'false'
      });
      // stop service
      await this.props.httpClient.post('/api/v1/service/matter/stop');
      this.setState({
        saving: false,
        error: null,
        nodes: [],
        matterEnabled: false
      });
    } catch (e) {
      console.error(e);
      this.setState({ saving: false, error: RequestStatus.Error });
    }
  };

  openNode = nodeId => {
    this.setState({ selectedNodeId: nodeId });
  };

  closeNode = () => {
    this.setState({ selectedNodeId: null });
  };

  toggleExpertMode = async () => {
    const expertMode = !this.state.expertMode;
    saveExpertMode(expertMode);
    await this.setState({ expertMode });
    await this.loadNodes();
  };

  setDecommissionFeedback = (nodeId, feedback) => {
    this.setState(prevState => {
      const decommissionFeedbacks = { ...prevState.decommissionFeedbacks };
      if (feedback) {
        decommissionFeedbacks[nodeId] = feedback;
      } else {
        delete decommissionFeedbacks[nodeId];
      }
      return { decommissionFeedbacks };
    });
  };

  // asked from the sheet of the node, once the user confirmed
  decommissionNode = async (node, deleteGladysDevices) => {
    const nodeId = node.node_id;
    // synchronous guard: setState is asynchronous, a double click would otherwise send two requests
    if (this.decommissionsInProgress.has(nodeId)) {
      return;
    }
    this.decommissionsInProgress.add(nodeId);
    const name = this.getNodeName(node);
    // only the devices the user saw in the confirmation are sent: the server deletes nothing else
    const gladysDeviceSelectors = deleteGladysDevices
      ? getLinkedGladysDevices(node).map(gladysDevice => gladysDevice.selector)
      : [];
    this.setDecommissionFeedback(nodeId, null);
    this.setState(prevState => ({
      // the node is leaving: its sheet closes, the outcome is shown above the list
      selectedNodeId: null,
      decommissioningNodes: {
        ...prevState.decommissioningNodes,
        [nodeId]: true
      }
    }));
    try {
      const result = await this.props.httpClient.post(`/api/v1/service/matter/node/${nodeId}/decommission`, {
        gladys_device_selectors: gladysDeviceSelectors
      });
      this.setDecommissionFeedback(nodeId, {
        status: 'success',
        name,
        forced: result.forced,
        deletedDevices: result.deleted_devices,
        failedDevices: result.failed_devices
      });
    } catch (e) {
      console.error(e);
      if (isAnswerFromGladys(e)) {
        // Gladys answered with an error: the node has not been removed
        const { data } = e.response;
        this.setDecommissionFeedback(nodeId, { status: 'error', name, message: data.error || data.message });
      } else {
        // timeout, connection lost, proxy or Gladys Plus error: Gladys may still have removed the node
        this.setDecommissionFeedback(nodeId, { status: 'noResponse', name });
      }
    }
    this.decommissionsInProgress.delete(nodeId);
    this.setState(prevState => ({
      decommissioningNodes: {
        ...prevState.decommissioningNodes,
        [nodeId]: false
      }
    }));
    // in every case, the list shows the actual state of the nodes
    await this.loadNodes();
  };

  enableMatter = async () => {
    this.setState({ saving: true });
    try {
      await this.props.httpClient.post('/api/v1/service/matter/variable/MATTER_ENABLED', {
        value: 'true'
      });
      // start service
      await this.props.httpClient.post('/api/v1/service/matter/start');
      // Load the nodes
      await this.loadNodes();

      this.setState({
        saving: false,
        error: null,
        matterEnabled: true
      });
    } catch (e) {
      console.error(e);
      this.setState({ saving: false, error: RequestStatus.Error });
    }
  };

  toggleDevice = devicePath => {
    this.setState(prevState => ({
      collapsedDevices: {
        ...prevState.collapsedDevices,
        [devicePath]: !prevState.collapsedDevices[devicePath]
      }
    }));
  };

  toggleKeys = clusterKey => {
    this.setState(prevState => ({
      visibleKeys: {
        ...prevState.visibleKeys,
        [clusterKey]: !prevState.visibleKeys[clusterKey]
      }
    }));
  };

  downloadNodesJson = () => {
    const { nodes } = this.state;
    const dataStr = JSON.stringify(nodes, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = window.URL.createObjectURL(dataBlob);

    // Create filename with local datetime
    const now = new Date();
    const datetime = now
      .toLocaleString('en-US', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      })
      .replace(/[/,:]/g, '-')
      .replace(/\s/g, '_');

    const filename = `matter-nodes-gladys-assistant-${datetime}.json`;

    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
  };

  showConfirmReset = () => {
    this.setState({ showConfirmReset: true });
  };

  cancelReset = () => {
    this.setState({ showConfirmReset: false });
  };

  confirmReset = async () => {
    this.setState({ showConfirmReset: false, resetting: true, resetError: null });
    try {
      await this.props.httpClient.post('/api/v1/service/matter/reset');
      this.setState({
        resetting: false,
        matterEnabled: false,
        nodes: []
      });
    } catch (e) {
      console.error(e);
      this.setState({ resetting: false, resetError: true });
    }
  };

  render() {
    const {
      matterEnabled,
      saving,
      error,
      nodes,
      loading,
      loadingNodes,
      decommissioningNodes,
      selectedNodeId,
      expertMode,
      decommissionFeedbacks,
      collapsedDevices,
      visibleKeys,
      hasIpv6,
      showConfirmReset,
      resetting,
      resetError
    } = this.state;
    const selectedNode = nodes.find(node => node.node_id === selectedNodeId);

    return (
      <MatterPage user={this.props.user}>
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">
              <Text id="integration.matter.settings.title" />
            </h3>
          </div>
          <div
            class={cx('card-body dimmer', {
              active: loading
            })}
          >
            <div class="loader" />
            <div class="dimmer-content">
              {hasIpv6 === false && (
                <div class="alert alert-danger">
                  <Text id="integration.matter.settings.ipv6NotEnabled" />
                </div>
              )}

              {hasIpv6 === true && (
                <div class="alert alert-success">
                  <Text id="integration.matter.settings.ipv6Enabled" />
                </div>
              )}

              {!matterEnabled && (
                <>
                  <div class="alert alert-warning">
                    <Text id="integration.matter.settings.disabledWarningSettings" />
                  </div>
                  <div class="form-group">
                    <button onClick={this.enableMatter} class="btn btn-success" disabled={saving}>
                      <Text id="integration.matter.settings.enableButton" />
                    </button>
                  </div>
                </>
              )}

              {matterEnabled && (
                <>
                  <div class="alert alert-info">
                    <Text id="integration.matter.settings.description" />
                  </div>

                  {error === RequestStatus.Error && (
                    <div class="alert alert-danger">
                      <Text id="integration.matter.settings.error" />
                    </div>
                  )}

                  <div class="mt-5">
                    <div class="d-flex justify-content-between align-items-center mb-4">
                      <h4 class="mb-0">
                        <Text id="integration.matter.settings.nodesTitle" />
                      </h4>
                      {expertMode && nodes && nodes.length > 0 && (
                        <button onClick={this.downloadNodesJson} class="btn btn-secondary btn-sm flex-shrink-0 ml-2">
                          <i class="fe fe-download" />
                          <span class="d-none d-sm-inline-block ml-2">
                            <Text id="integration.matter.settings.downloadNodesJson" />
                          </span>
                        </button>
                      )}
                    </div>

                    {Object.keys(decommissionFeedbacks).map(nodeId => (
                      <DecommissionFeedback
                        key={nodeId}
                        feedback={decommissionFeedbacks[nodeId]}
                        onDismiss={() => this.setDecommissionFeedback(nodeId, null)}
                      />
                    ))}

                    <div
                      class={cx('dimmer', {
                        active: loadingNodes || Object.values(decommissioningNodes).some(Boolean)
                      })}
                    >
                      <div class="loader" />
                      <div class="dimmer-content">
                        {nodes && nodes.length > 0 ? (
                          <MatterNodeList nodes={nodes} getNodeName={this.getNodeName} onOpenNode={this.openNode} />
                        ) : (
                          <div class="alert alert-secondary">
                            <Text id="integration.matter.settings.noNodesFound" />
                          </div>
                        )}
                      </div>
                    </div>

                    <div class="d-flex justify-content-between align-items-center mt-4 mb-4">
                      <div>
                        <div>
                          <Text id="integration.matter.settings.expertMode" />
                        </div>
                        <small class="text-muted">
                          <Text id="integration.matter.settings.expertModeDescription" />
                        </small>
                      </div>
                      <MobileSwitch
                        checked={expertMode}
                        onChange={this.toggleExpertMode}
                        label={get(this.props, 'intl.dictionary.integration.matter.settings.expertMode')}
                        dataCy="matter-expert-mode"
                      />
                    </div>

                    {expertMode && nodes && nodes.length > 0 && (
                      <MatterExpertTree
                        nodes={nodes}
                        collapsedDevices={collapsedDevices}
                        visibleKeys={visibleKeys}
                        toggleDevice={this.toggleDevice}
                        toggleKeys={this.toggleKeys}
                        getNodeName={this.getNodeName}
                      />
                    )}
                  </div>

                  <MatterNodeSheet
                    open={Boolean(selectedNode)}
                    nodeId={selectedNodeId}
                    node={selectedNode}
                    httpClient={this.props.httpClient}
                    user={this.props.user}
                    intl={this.props.intl}
                    decommissioning={Boolean(selectedNode && decommissioningNodes[selectedNode.node_id])}
                    onDecommission={this.decommissionNode}
                    onClose={this.closeNode}
                  />

                  <div class="form-group">
                    <button onClick={this.disableMatter} class="btn btn-danger" disabled={saving}>
                      <Text id="integration.matter.settings.disableButton" />
                    </button>
                  </div>

                  <div class="mt-5">
                    <h4>
                      <Text id="integration.matter.settings.reset.title" />
                    </h4>
                    <p class="text-muted">
                      <Text id="integration.matter.settings.reset.description" />
                    </p>

                    {resetError && (
                      <div class="alert alert-danger">
                        <Text id="integration.matter.settings.reset.error" />
                      </div>
                    )}

                    {!showConfirmReset && (
                      <button
                        class="btn btn-outline-danger"
                        onClick={this.showConfirmReset}
                        disabled={saving || resetting}
                      >
                        <Text id="integration.matter.settings.reset.button" />
                      </button>
                    )}

                    {showConfirmReset && (
                      <div class="d-flex flex-column align-items-start" style="row-gap: 1em">
                        <div class="alert alert-danger mb-0">
                          <Text id="integration.matter.settings.reset.confirmMessage" />
                        </div>
                        <div>
                          <button class="btn btn-danger" onClick={this.confirmReset} disabled={resetting}>
                            <Text id="integration.matter.settings.reset.confirmButton" />
                          </button>
                          <button class="btn ml-2" onClick={this.cancelReset} disabled={resetting}>
                            <Text id="integration.matter.settings.reset.cancelButton" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </MatterPage>
    );
  }
}

export default withIntlAsProp(connect('httpClient,user,session', {})(MatterSettingsPage));

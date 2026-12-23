import { Text, Localizer, MarkupText } from 'preact-i18n';
import cx from 'classnames';
import { Component } from 'preact';
import { connect } from 'unistore/preact';
import debounce from 'debounce';
import get from 'get-value';

import EmptyState from './EmptyState';
import { RequestStatus } from '../../../../utils/consts';
import { getMatterDeviceSaveError } from '../../../../utils/formatErrors';
import CardFilter from '../../../../components/layout/CardFilter';
import MatterDeviceBox from './MatterDeviceBox';
import MobileMatterDevices from './MobileMatterDevices';
import { withMobileViewport } from '../../../../components/mobile';
import MatterDeviceSaveErrorAlert from './MatterDeviceSaveErrorAlert';
import MatterPage from './MatterPage';
import DeviceFeatures from '../../../../components/device/view/DeviceFeatures';
import ConfirmSheet from '../../../../components/mobile/ConfirmSheet';
import { getDeviceParam, stripDeviceStatesForSave } from '../../../../utils/device';
import withIntlAsProp from '../../../../utils/withIntlAsProp';
import {
  MATTER_REGROUP_ERRORS,
  MATTER_WEBSOCKET_MESSAGE_TYPES
} from '../../../../../../server/services/matter/utils/constants';
import { UnavailableTag } from './MatterAvailability';
import {
  applyNodeStatus,
  buildNodesStatus,
  createStatusEventsTracker,
  getDeviceAvailability,
  getDevicePath,
  getDevicesToRegroup,
  keepFeatureNames,
  nameNewDevice,
  suggestDeviceName
} from './matterUtils';
import style from './style.css';

// Tells if a device already in Gladys is up to date with the device paired in Matter.
// Only the params the integration provides (the ones of the paired device) are compared: the Gladys
// device also carries params the integration doesn't manage (e.g. the `ENERGY_INDEX_LAST_PROCESSED_*`
// watermarks written by energy monitoring), which must not make it look "to update".
const compareDevices = (gladysDevice, pairedDevice) => {
  // If external_id is different, it's not the same device
  if (gladysDevice.external_id !== pairedDevice.external_id) {
    return false;
  }
  // Compare device features
  if (gladysDevice.features.length !== pairedDevice.features.length) {
    return false;
  }
  // We sort all features by external_id
  const gladysDeviceFeaturesExternalIdSorted = gladysDevice.features.map(f => f.external_id).sort();
  const pairedDeviceFeaturesExternalIdSorted = pairedDevice.features.map(f => f.external_id).sort();
  // We compare all features external_id
  for (let i = 0; i < gladysDeviceFeaturesExternalIdSorted.length; i++) {
    if (gladysDeviceFeaturesExternalIdSorted[i] !== pairedDeviceFeaturesExternalIdSorted[i]) {
      return false;
    }
  }
  // We compare all features unit
  const gladysDeviceFeaturesUnitSorted = gladysDevice.features.map(f => f.unit || 'empty').sort();
  const pairedDeviceFeaturesUnitSorted = pairedDevice.features.map(f => f.unit || 'empty').sort();
  for (let i = 0; i < gladysDeviceFeaturesUnitSorted.length; i++) {
    if (gladysDeviceFeaturesUnitSorted[i] !== pairedDeviceFeaturesUnitSorted[i]) {
      return false;
    }
  }
  // We compare the name & value of all params provided by the integration
  const gladysParams = gladysDevice.params || [];
  const pairedParams = pairedDevice.params || [];
  for (let i = 0; i < pairedParams.length; i++) {
    const sameParamInGladys = gladysParams.find(p => p.name === pairedParams[i].name);
    if (!sameParamInGladys) {
      return false;
    }
    if (pairedParams[i].value !== sameParamInGladys.value) {
      return false;
    }
  }
  return true;
};

// Updating a device already in Gladys only refreshes what the integration provides (features and
// params): the device keeps its id, selector, name and room, the names of its features, and the
// params the integration doesn't manage. Posting the paired device as-is would rename the device and
// its features, and delete those params. A feature new to Gladys gets a suggested name.
const mergePairedDeviceIntoGladysDevice = (gladysDevice, pairedDevice, dictionary) => {
  const { matter_naming: naming, ...device } = pairedDevice;
  const pairedParams = pairedDevice.params || [];
  const paramsNotManagedByMatter = (gladysDevice.params || []).filter(
    gladysParam => !pairedParams.some(pairedParam => pairedParam.name === gladysParam.name)
  );
  return {
    ...device,
    id: gladysDevice.id,
    selector: gladysDevice.selector,
    name: gladysDevice.name,
    room_id: gladysDevice.room_id,
    features: keepFeatureNames(
      pairedDevice.features || [],
      feature => (gladysDevice.features || []).find(gladysFeature => gladysFeature.external_id === feature.external_id),
      dictionary
    ),
    params: [...pairedParams, ...paramsNotManagedByMatter]
  };
};

const findGladysDeviceByExternalId = (matterDevices, externalId) =>
  matterDevices.find(device => device.external_id === externalId);

// A re-paired device (new node id) replaces the existing Gladys device, and a paired device is saved
// on the device its product was regrouped into: on top of the merge, every matched feature takes over
// the id, the selector, the history setting and the energy parent of the existing feature.
// The paired device is not mutated, so a failed save leaves its card as it was.
const replaceGladysDeviceWithPairedDevice = (gladysDevice, pairedDevice, dictionary) => {
  // a feature keeps the path of its endpoint, which may not be the path of its device (a Gladys
  // device is a product, server/services/matter/docs/names-and-nodes.md, A.4): only the node changes
  const gladysFeatures = new Map(gladysDevice.features.map(feature => [getDevicePath(feature.external_id), feature]));
  const deviceToSave = mergePairedDeviceIntoGladysDevice(gladysDevice, pairedDevice, dictionary);

  // the energy features derived by the server point to the ids of the paired features:
  // their parents follow the ids taken over from the existing device
  const replacedFeatureIds = new Map();
  deviceToSave.features = deviceToSave.features.map(pairedFeature => {
    const feature = { ...pairedFeature };
    // the existing feature is the same one, on the former node or on this one
    const gladysFeature = gladysFeatures.get(getDevicePath(feature.external_id));
    // If a matching feature is found, give the id of the feature
    if (gladysFeature) {
      if (feature.id) {
        replacedFeatureIds.set(feature.id, gladysFeature.id);
      }
      feature.id = gladysFeature.id;
      feature.selector = gladysFeature.selector;
      feature.name = gladysFeature.name;
      feature.keep_history = gladysFeature.keep_history;
      // the server could not see the existing device (new node id): its index fell back on the
      // main meter, the meter the user chose (or none, for a root) is kept
      feature.energy_parent_id = gladysFeature.energy_parent_id || null;
    }
    return feature;
  });
  deviceToSave.features.forEach(feature => {
    if (feature.energy_parent_id && replacedFeatureIds.has(feature.energy_parent_id)) {
      feature.energy_parent_id = replacedFeatureIds.get(feature.energy_parent_id);
    }
  });
  return deviceToSave;
};

const getDeviceNames = devices => devices.map(device => device.name).join(', ');

const getDeviceIdentity = ({ id, external_id: externalId }) => ({ id, external_id: externalId });

const isSameDevice = (device, otherDevice) =>
  device.id === otherDevice.id && device.external_id === otherDevice.external_id;

// Why the server refused a regroup: nothing was changed
const REGROUP_ERROR_MESSAGES = {
  [MATTER_REGROUP_ERRORS.DEVICES_CHANGED]: 'integration.matter.error.regroupDevicesChanged',
  [MATTER_REGROUP_ERRORS.DEVICE_BUSY]: 'integration.matter.error.regroupDeviceBusy',
  [MATTER_REGROUP_ERRORS.DUPLICATE_FEATURES]: 'integration.matter.error.regroupDuplicateFeatures',
  [MATTER_REGROUP_ERRORS.CONTRACTS_OVERLAP]: 'integration.matter.error.regroupContractsOverlap'
};

const getRegroupError = error => {
  // a conflict has its message in `error`, the other errors in `message`
  const data = get(error, 'response.data') || {};
  const errorMessage = REGROUP_ERROR_MESSAGES[data.error] || REGROUP_ERROR_MESSAGES[data.message];
  return errorMessage ? { errorMessage, errorDetail: null, isKnownError: true } : getMatterDeviceSaveError(error);
};

// The confirmation of a regroup: it can not be undone
const getRegroupConfirm = (devicesToRegroup, dictionary) => ({
  title: get(dictionary, 'integration.matter.device.regroupConfirmTitle'),
  text: (
    <Text id="integration.matter.device.regroupConfirmText" fields={{ devices: getDeviceNames(devicesToRegroup) }} />
  ),
  confirmLabel: <Text id="integration.matter.device.regroup" />
});

class MatterDevices extends Component {
  constructor(props) {
    super(props);
    // the status messages received while the nodes are requested win over the answer
    this.statusEvents = createStatusEventsTracker();
    this.state = {
      search: '',
      orderDir: 'asc',
      matterDevices: [],
      // every Matter device of Gladys, whatever the search: the paired devices are compared with them
      allMatterDevices: [],
      pairedDevices: [],
      getGladysDevicesLoading: true,
      getPairedDevicesLoading: true,
      error: null,
      matterEnabled: null,
      devicesThatAlreadyExistButWithDifferentNodeId: new Map(),
      // the devices of Gladys each paired device regroups (one device per product, not per endpoint)
      devicesToRegroup: new Map(),
      // the paired device whose regroup is asked, and the devices the confirmation names (kept while
      // it slides out): only those are regrouped
      regroupConfirmDevice: null,
      regroupConfirmDevices: [],
      regroupConfirmOpen: false,
      // the status of each node, kept live by the matter.node-status-changed message
      nodesStatus: new Map(),
      pairedDeviceErrors: new Map(),
      pairedDeviceLoading: new Map()
    };
    this.debouncedGetMatterDevices = debounce(this.getMatterDevices, 200).bind(this);
  }

  init = async () => {
    await Promise.all([this.loadConfiguration(), this.getHouses()]);
    if (this.state.matterEnabled) {
      await this.getMatterDevices();
      // We need to wait before getting all matter devices before being able to load paired devices
      await this.getPairedDevices();
    }
  };

  loadConfiguration = async () => {
    try {
      const { value } = await this.props.httpClient.get('/api/v1/service/matter/variable/MATTER_ENABLED');
      const matterEnabled = value === 'true';
      await this.setState({
        matterEnabled
      });
    } catch (e) {
      console.error(e);
      await this.setState({
        matterEnabled: false
      });
      if (e.response && e.response.status !== 404) {
        this.setState({ error: RequestStatus.Error });
      }
    }
  };

  componentWillMount() {
    this.init();
  }

  componentDidMount() {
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

  handleNodeStatusChanged = payload => {
    this.statusEvents.record(payload);
    this.setState(prevState => ({ nodesStatus: applyNodeStatus(prevState.nodesStatus, payload) }));
  };

  getDictionary = () => get(this.props, 'intl.dictionary');

  // The search only filters the list of devices shown on the page: a paired device is compared with,
  // and merged into, the device of Gladys that has its external_id, whatever its name
  getAllGladysMatterDevices = () =>
    this.props.httpClient.get('/api/v1/service/matter/device', {
      order_dir: this.state.orderDir || 'asc'
    });

  getMatterDevices = async () => {
    try {
      await this.setState({ getGladysDevicesLoading: true });
      const options = {
        order_dir: this.state.orderDir || 'asc'
      };
      if (this.state.search && this.state.search.length) {
        options.search = this.state.search;
      }

      const matterDevices = await this.props.httpClient.get('/api/v1/service/matter/device', options);
      const allMatterDevices = options.search ? await this.getAllGladysMatterDevices() : matterDevices;
      this.setState({
        matterDevices,
        allMatterDevices,
        error: null,
        getGladysDevicesLoading: false
      });
      await this.getNodes();
    } catch (e) {
      console.error(e);
      this.setState({
        error: RequestStatus.Error,
        getGladysDevicesLoading: false
      });
    }
  };

  getPairedDevices = async () => {
    try {
      await this.setState({ getPairedDevicesLoading: true });
      const pairedDevices = await this.props.httpClient.get('/api/v1/service/matter/paired-device');

      // Filter out devices that are already in Gladys
      const filteredPairedDevices = pairedDevices.filter(
        // We compare all devices by external_id and features external_id
        pairedDevice => !this.state.allMatterDevices.some(gladysDevice => compareDevices(gladysDevice, pairedDevice))
      );

      const devicesThatAlreadyExistButWithDifferentNodeId = new Map();

      // The external_id of a Matter device is `matter:<nodeId>:<devicePath>`.
      // The device path identifies the endpoint inside the node and is stable across re-pairings,
      // while the node id changes when a device is re-commissioned. We use UNIQUE_ID + device path
      // to reliably match a paired device with its already-existing counterpart in Gladys, even
      // when multiple endpoints of the same physical device share the same UNIQUE_ID.
      const getDevicePath = externalId =>
        externalId
          .split(':')
          .slice(2)
          .join(':');

      // We index all devices already in Gladys by `<unique_id>::<device_path>`
      const existingDevicesByUniqueIdAndPath = new Map();
      this.state.allMatterDevices.forEach(device => {
        const deviceUniqueId = getDeviceParam(device, 'UNIQUE_ID');
        if (!deviceUniqueId) {
          return;
        }
        existingDevicesByUniqueIdAndPath.set(`${deviceUniqueId}::${getDevicePath(device.external_id)}`, device);
      });

      // For each paired device, we look for an existing Gladys device with the same UNIQUE_ID and
      // the same device path. If found and the external_id differs (i.e. the node id has changed),
      // we register it so the user can update the existing device instead of creating a duplicate.
      pairedDevices.forEach(pairedDevice => {
        const pairedDeviceUniqueId = getDeviceParam(pairedDevice, 'UNIQUE_ID');
        if (!pairedDeviceUniqueId) {
          return;
        }
        const existingDevice = existingDevicesByUniqueIdAndPath.get(
          `${pairedDeviceUniqueId}::${getDevicePath(pairedDevice.external_id)}`
        );
        if (existingDevice && existingDevice.external_id !== pairedDevice.external_id) {
          devicesThatAlreadyExistButWithDifferentNodeId.set(pairedDevice.external_id, existingDevice.external_id);
        }
      });

      // The devices added before, one per endpoint, that the device of their product regroups
      // (server/services/matter/docs/names-and-nodes.md, A.4)
      const devicesToRegroup = new Map();
      filteredPairedDevices.forEach(pairedDevice => {
        const replacedDevice = findGladysDeviceByExternalId(
          this.state.allMatterDevices,
          devicesThatAlreadyExistButWithDifferentNodeId.get(pairedDevice.external_id)
        );
        const devices = getDevicesToRegroup(pairedDevice, this.state.allMatterDevices, replacedDevice);
        if (devices.length > 0) {
          devicesToRegroup.set(pairedDevice.external_id, devices);
        }
      });

      this.setState({
        pairedDevices: filteredPairedDevices,
        devicesThatAlreadyExistButWithDifferentNodeId,
        devicesToRegroup,
        getPairedDevicesLoading: false
      });
    } catch (e) {
      console.error(e);
      this.setState({ getPairedDevicesLoading: false });
    }
  };

  getNodes = async () => {
    try {
      const { result: nodes, events } = await this.statusEvents.during(() =>
        this.props.httpClient.get('/api/v1/service/matter/node')
      );
      this.setState({
        nodesStatus: events.reduce(applyNodeStatus, buildNodesStatus(nodes))
      });
    } catch (e) {
      console.error(e);
    }
  };

  setPairedDeviceLoading = (externalId, loading) => {
    this.setState(prevState => {
      const pairedDeviceLoading = new Map(prevState.pairedDeviceLoading);
      if (loading) {
        pairedDeviceLoading.set(externalId, true);
      } else {
        pairedDeviceLoading.delete(externalId);
      }
      return { pairedDeviceLoading };
    });
  };

  setPairedDeviceError = (externalId, error) => {
    this.setState(prevState => {
      const pairedDeviceErrors = new Map(prevState.pairedDeviceErrors);
      if (error) {
        pairedDeviceErrors.set(externalId, error);
      } else {
        pairedDeviceErrors.delete(externalId);
      }
      return { pairedDeviceErrors };
    });
  };

  // resolves to false when the device could not be added (the phone sheet then stays open)
  addDeviceToGladys = async device => {
    const { external_id: externalId } = device;
    this.setPairedDeviceLoading(externalId, true);
    this.setPairedDeviceError(externalId, null);
    try {
      // A device with this external_id may already be in Gladys ("Update"): the server would then
      // update it with the posted object, so we only refresh what the integration provides.
      // The devices are read again: the list of the page is filtered by the search, and the params
      // the core writes (energy watermarks) may have moved since the page was loaded
      const allGladysDevices = await this.getAllGladysMatterDevices();
      const existingGladysDevice = findGladysDeviceByExternalId(allGladysDevices, externalId);
      // a new device is named in the language of the user
      // (server/services/matter/docs/names-and-nodes.md)
      const deviceToSave = existingGladysDevice
        ? mergePairedDeviceIntoGladysDevice(existingGladysDevice, device, this.getDictionary())
        : nameNewDevice(device, this.getDictionary());
      await this.props.httpClient.post('/api/v1/device', stripDeviceStatesForSave(deviceToSave));
      await this.getMatterDevices();
      await this.getPairedDevices();
      return true;
    } catch (e) {
      console.error(e);
      this.setPairedDeviceError(externalId, getMatterDeviceSaveError(e));
      return false;
    } finally {
      this.setPairedDeviceLoading(externalId, false);
    }
  };

  replaceGladysDevice = async device => {
    const { external_id: externalId } = device;
    this.setPairedDeviceLoading(externalId, true);
    this.setPairedDeviceError(externalId, null);
    try {
      // read again, like an update: not filtered by the search, and with the latest core params
      const allGladysDevices = await this.getAllGladysMatterDevices();
      const gladysDevice = findGladysDeviceByExternalId(
        allGladysDevices,
        this.state.devicesThatAlreadyExistButWithDifferentNodeId.get(externalId)
      );

      if (!gladysDevice) {
        this.setPairedDeviceError(externalId, {
          errorMessage: 'integration.matter.error.replaceDeviceNotFound',
          errorDetail: null,
          isKnownError: true
        });
        return false;
      }

      // On a copy: the paired device of the list stays as it was published until the list is
      // loaded again. A replacement that fails must not leave its card (or its phone row, whose
      // sheet stays open on a failure) under the name and the ids of the existing device.
      const deviceToSave = replaceGladysDeviceWithPairedDevice(gladysDevice, device, this.getDictionary());
      await this.props.httpClient.post('/api/v1/device', stripDeviceStatesForSave(deviceToSave));
      await this.getMatterDevices();
      await this.getPairedDevices();
      return true;
    } catch (e) {
      console.error(e);
      this.setPairedDeviceError(externalId, getMatterDeviceSaveError(e));
      return false;
    } finally {
      this.setPairedDeviceLoading(externalId, false);
    }
  };

  // One Gladys device per product (server/services/matter/docs/names-and-nodes.md, A.4): the server
  // moves the features of the devices added before, one per endpoint, to one of them, then the paired
  // device is saved on it like any other one. A save that fails loses nothing: the device kept has
  // every feature, and its card offers to update or replace it. Only the devices the user confirmed
  // are regrouped. Resolves to false when the regroup could not be done.
  regroupDevices = async (device, confirmedDevices) => {
    const { external_id: externalId } = device;
    this.setPairedDeviceLoading(externalId, true);
    this.setPairedDeviceError(externalId, null);
    try {
      // read again: not filtered by the search, and as they are now
      const allGladysDevices = await this.getAllGladysMatterDevices();
      const replacedDevice = findGladysDeviceByExternalId(
        allGladysDevices,
        this.state.devicesThatAlreadyExistButWithDifferentNodeId.get(externalId)
      );
      const devicesToRegroup = getDevicesToRegroup(device, allGladysDevices, replacedDevice);
      // a device the confirmation did not name (added or re-paired since the page was loaded) is not
      // regrouped without asking: nothing is, the list shown again names it
      if (devicesToRegroup.some(gladysDevice => !confirmedDevices.some(other => isSameDevice(gladysDevice, other)))) {
        this.setPairedDeviceError(externalId, {
          errorMessage: 'integration.matter.error.regroupDevicesChanged',
          errorDetail: null,
          isKnownError: true
        });
        await this.getMatterDevices();
        await this.getPairedDevices();
        return false;
      }
      // the device of the product is kept, or any other when it is not in Gladys
      const keptDevice =
        replacedDevice || findGladysDeviceByExternalId(allGladysDevices, externalId) || devicesToRegroup[0];
      const otherDevices = devicesToRegroup.filter(gladysDevice => gladysDevice !== keptDevice);
      const regroupedDevice =
        otherDevices.length > 0
          ? await this.props.httpClient.post('/api/v1/service/matter/regroup', {
              device: getDeviceIdentity(keptDevice),
              devices_to_regroup: otherDevices.map(getDeviceIdentity)
            })
          : keptDevice;
      const deviceToSave = regroupedDevice
        ? replaceGladysDeviceWithPairedDevice(regroupedDevice, device, this.getDictionary())
        : nameNewDevice(device, this.getDictionary());
      await this.props.httpClient.post('/api/v1/device', stripDeviceStatesForSave(deviceToSave));
      await this.getMatterDevices();
      await this.getPairedDevices();
      return true;
    } catch (e) {
      console.error(e);
      this.setPairedDeviceError(externalId, getRegroupError(e));
      // the devices may be regrouped already, or have changed
      await this.getMatterDevices();
      await this.getPairedDevices();
      return false;
    } finally {
      this.setPairedDeviceLoading(externalId, false);
    }
  };

  askRegroup = device =>
    this.setState(prevState => ({
      regroupConfirmDevice: device,
      regroupConfirmDevices: prevState.devicesToRegroup.get(device.external_id) || [],
      regroupConfirmOpen: true
    }));

  cancelRegroup = () => this.setState({ regroupConfirmOpen: false });

  // one confirmation is one regroup: the confirmation closes before the regroup starts
  confirmRegroup = async () => {
    if (!this.state.regroupConfirmOpen) {
      return;
    }
    this.setState({ regroupConfirmOpen: false });
    await this.regroupDevices(this.state.regroupConfirmDevice, this.state.regroupConfirmDevices);
  };

  async getHouses() {
    this.setState({
      housesGetStatus: RequestStatus.Getting
    });
    try {
      const params = {
        expand: 'rooms'
      };
      const housesWithRooms = await this.props.httpClient.get('/api/v1/house', params);
      this.setState({
        housesWithRooms,
        housesGetStatus: RequestStatus.Success
      });
    } catch (e) {
      this.setState({
        housesGetStatus: RequestStatus.Error
      });
    }
  }

  search = async e => {
    await this.setState({
      search: e.target.value
    });
    this.debouncedGetMatterDevices();
    // No need to call getPairedDevices here as we filter them client-side in render
  };

  changeOrderDir = async e => {
    await this.setState({
      orderDir: e.target.value
    });
    this.getMatterDevices();
    // No need to call getPairedDevices here as we sort them client-side in render
  };

  render(
    props,
    {
      orderDir,
      search,
      getGladysDevicesLoading,
      getPairedDevicesLoading,
      error,
      matterDevices,
      allMatterDevices,
      pairedDevices,
      housesWithRooms,
      devicesThatAlreadyExistButWithDifferentNodeId,
      devicesToRegroup,
      regroupConfirmDevice,
      regroupConfirmDevices,
      regroupConfirmOpen,
      matterEnabled,
      nodesStatus,
      pairedDeviceErrors,
      pairedDeviceLoading
    }
  ) {
    // A paired device that updates a device of Gladys is shown under the name of that device
    const getDeviceToUpdate = device =>
      devicesThatAlreadyExistButWithDifferentNodeId.has(device.external_id)
        ? undefined
        : findGladysDeviceByExternalId(allMatterDevices, device.external_id);
    const getPairedDeviceTitle = device => {
      const deviceToUpdate = getDeviceToUpdate(device);
      return (deviceToUpdate && deviceToUpdate.name) || suggestDeviceName(device, this.getDictionary()) || device.model;
    };

    // Apply client-side filtering to paired devices
    const filteredPairedDevices = pairedDevices.filter(device => {
      // If no search term, include all devices
      if (!search || search.trim() === '') {
        return true;
      }

      // Search in the name shown on the card, the name and the model published by Matter
      const searchLower = search.toLowerCase();
      return [getPairedDeviceTitle(device), device.name, device.model].some(
        value => value && value.toLowerCase().includes(searchLower)
      );
    });

    // Apply client-side sorting to paired devices
    const sortedPairedDevices = [...filteredPairedDevices].sort((a, b) => {
      const nameA = (getPairedDeviceTitle(a) || '').toLowerCase();
      const nameB = (getPairedDeviceTitle(b) || '').toLowerCase();

      if (orderDir === 'asc') {
        return nameA.localeCompare(nameB);
      } else {
        return nameB.localeCompare(nameA);
      }
    });

    // On a phone the same lists are rows opening a sheet
    // (docs/specs/mobile-pages/integration-devices.md)
    if (props.isMobile) {
      return (
        <MatterPage user={props.user}>
          <MobileMatterDevices
            orderDir={orderDir}
            search={search}
            onSearch={this.search}
            onOrderChange={this.changeOrderDir}
            refresh={this.init}
            getGladysDevicesLoading={getGladysDevicesLoading}
            getPairedDevicesLoading={getPairedDevicesLoading}
            error={error}
            matterEnabled={matterEnabled}
            matterDevices={matterDevices}
            pairedItems={sortedPairedDevices.map(device => {
              const isNodeIdChanged = devicesThatAlreadyExistButWithDifferentNodeId.has(device.external_id);
              const regroupedDevices = devicesToRegroup.get(device.external_id);
              return {
                device,
                pairedError: pairedDeviceErrors.get(device.external_id),
                isNodeIdChanged,
                // the devices added before, one per endpoint, that this device replaces
                devicesToRegroup: regroupedDevices,
                regroupConfirm: regroupedDevices && getRegroupConfirm(regroupedDevices, this.getDictionary()),
                // like the desktop card: looked up whatever the search, and named after the Gladys device
                isUpdate: Boolean(getDeviceToUpdate(device)),
                title: getPairedDeviceTitle(device),
                availability: getDeviceAvailability(device, nodesStatus)
              };
            })}
            hasPairedDevices={pairedDevices.length > 0}
            housesWithRooms={housesWithRooms}
            nodesStatus={nodesStatus}
            addDeviceToGladys={this.addDeviceToGladys}
            replaceGladysDevice={this.replaceGladysDevice}
            regroupDevices={this.regroupDevices}
          />
        </MatterPage>
      );
    }

    return (
      <MatterPage user={props.user}>
        <div class="card">
          <div class="card-header">
            <h1 class="card-title">
              <Text id="integration.matter.device.title" />
            </h1>
            <div class="page-options d-flex">
              <Localizer>
                <CardFilter
                  changeOrderDir={this.changeOrderDir}
                  orderValue={orderDir}
                  search={this.search}
                  searchValue={search}
                  searchPlaceHolder={<Text id="device.searchPlaceHolder" />}
                />
              </Localizer>
              <button onClick={this.init} class="btn btn-sm btn-outline-primary ml-2 flex-shrink-0">
                <i class="fe fe-refresh-cw" />
              </button>
            </div>
          </div>
          <div class="card-body">
            <div
              class={cx('dimmer', {
                active: getGladysDevicesLoading
              })}
            >
              <div class="loader" />
              <div class="dimmer-content">
                {!matterEnabled && (
                  <div class="alert alert-warning">
                    <MarkupText id="integration.matter.settings.disabledWarning" />
                  </div>
                )}
                {getPairedDevicesLoading && (
                  <div class="alert alert-info">
                    <h4 class="alert-heading text-center">
                      <Text id="integration.matter.device.refreshMatterDevices" />
                    </h4>
                    <p class="text-center">
                      <Text id="integration.matter.device.refreshMatterDevicesDescription" />
                    </p>
                    <div class="dimmer active">
                      <div class="loader" />
                      <div class={cx('dimmer-content', style.pairedDeviceLoadingContent)} />
                    </div>
                  </div>
                )}
                {sortedPairedDevices && sortedPairedDevices.length > 0 && (
                  <div class="alert alert-info">
                    <h4 class="alert-heading">
                      <Text id="integration.matter.device.pairedDevicesTitle" />
                    </h4>
                    <div class="row mt-4">
                      {sortedPairedDevices.map(device => {
                        const pairedError = pairedDeviceErrors.get(device.external_id);
                        const isPairedDeviceLoading = pairedDeviceLoading.get(device.external_id);
                        const isNodeIdChanged = devicesThatAlreadyExistButWithDifferentNodeId.has(device.external_id);
                        const isUpdate = !!getDeviceToUpdate(device);
                        // the devices added before, one per endpoint, that this device replaces
                        const regroupedDevices = devicesToRegroup.get(device.external_id);

                        return (
                          <div key={device.external_id} class="col-md-6" data-cy="matter-paired-device">
                            <div class="card">
                              <div class="card-header">
                                {/* an update card names the Gladys device it applies to */}
                                {getPairedDeviceTitle(device)}
                                <UnavailableTag availability={getDeviceAvailability(device, nodesStatus)} />
                              </div>
                              <div
                                class={cx('dimmer', {
                                  active: isPairedDeviceLoading
                                })}
                              >
                                <div class="loader" />
                                <div class="dimmer-content">
                                  <div class="card-body">
                                    {pairedError && (
                                      <MatterDeviceSaveErrorAlert
                                        errorMessage={pairedError.errorMessage}
                                        errorDetail={pairedError.errorDetail}
                                        isKnownError={pairedError.isKnownError}
                                      />
                                    )}
                                    {regroupedDevices && (
                                      <div class="alert alert-info" data-cy="matter-paired-device-regroup-notice">
                                        <Text
                                          id="integration.matter.device.regroupNotice"
                                          fields={{ devices: getDeviceNames(regroupedDevices) }}
                                        />
                                      </div>
                                    )}
                                    {!regroupedDevices && isNodeIdChanged && (
                                      <div class="alert alert-info">
                                        <Text id="integration.matter.device.deviceAlreadyExist" />
                                      </div>
                                    )}
                                    {!regroupedDevices && isUpdate && (
                                      <div class="alert alert-info">
                                        <Text id="integration.matter.device.deviceHasUpdates" />
                                      </div>
                                    )}
                                    {device.features && device.features.length > 0 && (
                                      <div class="form-group">
                                        <label class="form-label">
                                          <Text id="integration.matter.featuresLabel" />
                                        </label>
                                        <DeviceFeatures features={device.features} />
                                      </div>
                                    )}
                                    {regroupedDevices && (
                                      <div class="form-group">
                                        <button
                                          onClick={() => this.askRegroup(device)}
                                          data-cy="matter-paired-device-regroup"
                                          class={cx('btn btn-info', {
                                            loading: isPairedDeviceLoading
                                          })}
                                          disabled={isPairedDeviceLoading}
                                        >
                                          <Text id="integration.matter.device.regroup" />
                                        </button>
                                      </div>
                                    )}
                                    {!regroupedDevices && isNodeIdChanged && (
                                      <div class="form-group">
                                        <button
                                          onClick={() => this.replaceGladysDevice(device)}
                                          data-cy="matter-paired-device-replace"
                                          class={cx('btn btn-info', {
                                            loading: isPairedDeviceLoading
                                          })}
                                          disabled={isPairedDeviceLoading}
                                        >
                                          <Text id="integration.matter.device.replaceExisting" />
                                        </button>
                                      </div>
                                    )}
                                    {!regroupedDevices && !isNodeIdChanged && (
                                      <div class="form-group">
                                        <button
                                          onClick={() => this.addDeviceToGladys(device)}
                                          data-cy="matter-paired-device-save"
                                          class={cx('btn', isUpdate ? 'btn-info' : 'btn-success', {
                                            loading: isPairedDeviceLoading
                                          })}
                                          disabled={isPairedDeviceLoading}
                                        >
                                          <Text
                                            id={
                                              isUpdate
                                                ? 'integration.matter.device.updateInGladys'
                                                : 'integration.matter.device.addToGladys'
                                            }
                                          />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {error && (
                  <div class="alert alert-danger">
                    <Text id="integration.matter.error.getDevicesError" />
                  </div>
                )}
                <div class="row">
                  {matterDevices &&
                    matterDevices.length > 0 &&
                    matterDevices.map((device, index) => (
                      <MatterDeviceBox
                        key={device.external_id}
                        editable
                        saveButton
                        deleteButton
                        device={device}
                        deviceIndex={index}
                        refreshMatterDevices={this.init}
                        nodesStatus={nodesStatus}
                        housesWithRooms={housesWithRooms}
                      />
                    ))}
                  {matterDevices && matterDevices.length === 0 && pairedDevices && pairedDevices.length === 0 && (
                    <EmptyState matterEnabled={matterEnabled} />
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
        {/* a regroup can not be undone: nothing is regrouped without a confirmation */}
        <ConfirmSheet
          open={regroupConfirmOpen}
          {...(regroupConfirmDevice ? getRegroupConfirm(regroupConfirmDevices, this.getDictionary()) : {})}
          onConfirm={this.confirmRegroup}
          onCancel={this.cancelRegroup}
          dataCy="matter-regroup-confirm"
        />
      </MatterPage>
    );
  }
}

export default withIntlAsProp(connect('httpClient,user,session', {})(withMobileViewport(MatterDevices)));

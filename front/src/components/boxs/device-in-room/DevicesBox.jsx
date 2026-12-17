import { Component } from 'preact';
import { connect } from 'unistore/preact';
import Promise from 'bluebird';
import get from 'get-value';
import withIntlAsProp from '../../../utils/withIntlAsProp';
import { RequestStatus } from '../../../utils/consts';
import {
  WEBSOCKET_MESSAGE_TYPES,
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES
} from '../../../../../server/utils/constants';
import DeviceCard from './DeviceCard';
import debounce from 'debounce';
import { getDeviceName } from '../../../utils/device';
import { COMMAND_CLIENT_ID, getCommandNotSentCause, sendDeviceFeatureValue } from '../../../utils/deviceCommand';

// A dynamic select holds a string state: its widget reads last_value_string
const isTextSelectFeature = feature =>
  feature.category === DEVICE_FEATURE_CATEGORIES.TEXT && feature.type === DEVICE_FEATURE_TYPES.TEXT.SELECT;

// Any read-only binary feature (opening sensor, motion sensor, presence, leak...) can display
// the date at which its current state was reached.
const isBinarySensorFeature = feature =>
  feature.read_only === true && feature.type === DEVICE_FEATURE_TYPES.SENSOR.BINARY;

const updateDeviceFeatures = (deviceFeatures, deviceFeatureSelector, lastValue, lastValueChange) => {
  return deviceFeatures.map(feature => {
    if (feature.selector === deviceFeatureSelector) {
      // The branch is on the FEATURE, not on typeof lastValue: numeric widgets (sliders,
      // number inputs...) pass the raw DOM string while still reading last_value, so a
      // typeof check would break their optimistic update
      if (isTextSelectFeature(feature)) {
        return {
          ...feature,
          // null: no state at all (a failed first command puts the feature back there)
          last_value_string: lastValue === null ? null : `${lastValue}`,
          last_value_changed: lastValueChange
        };
      }
      return {
        ...feature,
        last_value: lastValue,
        last_value_changed: lastValueChange
      };
    }
    return feature;
  });
};

// A state of a feature the box does not show changes nothing in it. Every box receives every
// device event of the house: without this check, each of them re-rendered all its rows, and a
// native select open in one of them (a mode picker on Android) was disturbed by states of
// devices that have nothing to do with it.
const hasDeviceFeature = (deviceFeatures, deviceFeatureSelector) =>
  Array.isArray(deviceFeatures) && deviceFeatures.some(feature => feature.selector === deviceFeatureSelector);

// A new state is a state change only when the value actually differs from the one displayed,
// so a sensor re-publishing the same value never resets the displayed date.
const getUpdatedLastStateChanges = (
  lastStateChanges,
  deviceFeatures,
  deviceFeatureSelector,
  lastValue,
  lastValueChange
) => {
  const feature = deviceFeatures.find(
    f => f.selector === deviceFeatureSelector && isBinarySensorFeature(f) && f.last_value !== lastValue
  );
  if (!feature) {
    return lastStateChanges;
  }
  return { ...lastStateChanges, [deviceFeatureSelector]: lastValueChange };
};

// A websocket state change can land while the history request is in flight: the fetched snapshot
// was taken before it, so replacing the whole map would put back a date older than the one already
// displayed. Each selector keeps the most recent of the two dates instead.
const mergeLastStateChanges = (currentLastStateChanges, fetchedLastStateChanges) => {
  const mergedLastStateChanges = { ...currentLastStateChanges };
  Object.keys(fetchedLastStateChanges).forEach(selector => {
    const currentDate = mergedLastStateChanges[selector];
    const fetchedDate = fetchedLastStateChanges[selector];
    if (!currentDate || (fetchedDate && new Date(fetchedDate) > new Date(currentDate))) {
      mergedLastStateChanges[selector] = fetchedDate;
    }
  });
  return mergedLastStateChanges;
};

const updateDeviceFeaturesString = (deviceFeatures, deviceFeatureSelector, lastValueString, lastValueChange) => {
  return deviceFeatures.map(feature => {
    if (feature.selector === deviceFeatureSelector) {
      return {
        ...feature,
        last_value_string: lastValueString,
        last_value_changed: lastValueChange
      };
    }
    return feature;
  });
};

class DevicesComponent extends Component {
  constructor(props) {
    super(props);
    this.state = {
      deviceFeatures: [],
      lastStateChanges: {},
      lastStateChangesError: false,
      status: RequestStatus.Getting
    };
    this.wasDisconnected = false;
    // Selectors whose displayed value may be older than a state missed while the websocket was
    // down. A state compared with such a value says nothing of a state change: with 0 on display,
    // a missed 1, then the same 1 reported again after the reconnection, that report would be
    // taken for the change. It updates the value, which is current again from then on.
    this.staleValueSelectors = new Set();
    this.pendingCommands = new Map();
  }

  handleWebsocketConnected = ({ connected }) => {
    // When the websocket is disconnected, we refresh the data when the websocket is reconnected
    if (!connected) {
      this.wasDisconnected = true;
      this.staleValueSelectors = new Set(this.state.deviceFeatures.map(feature => feature.selector));
    } else if (this.wasDisconnected) {
      this.refreshData();
      this.wasDisconnected = false;
    }
  };

  refreshData = () => {
    this.getDeviceFeatures();
  };

  // Order and names of loaded features, from the CURRENT box config. Names
  // are aligned with device_features, so they are looked up by selector: a
  // selector whose feature no longer exists must not shift the names of the
  // features after it.
  sortAndName = deviceFeatures => {
    const selectors = this.props.box.device_features || [];
    const names = this.props.box.device_feature_names || [];
    return [...deviceFeatures]
      .sort((a, b) => selectors.indexOf(a.selector) - selectors.indexOf(b.selector))
      .map(deviceFeature => ({ ...deviceFeature, new_label: names[selectors.indexOf(deviceFeature.selector)] }));
  };

  getDeviceFeatures = async () => {
    // only the latest request commits: in the editor the config changes
    // under a pending request, and an older response finishing last must
    // not bring back an older order
    this.requestId = (this.requestId || 0) + 1;
    const requestId = this.requestId;
    // nothing selected: nothing to fetch — an empty device_feature_selectors
    // filter is no filter at all, and the API would return every device of
    // the house (a widget emptied in the editor showed them all)
    if ((this.props.box.device_features || []).length === 0) {
      this.setState({ deviceFeatures: [], status: RequestStatus.Success });
      return;
    }
    this.setState({ status: RequestStatus.Getting });
    try {
      const deviceFeatureSelectors = this.props.box.device_features;
      const devices = await this.props.httpClient.get(`/api/v1/device`, {
        device_feature_selectors: deviceFeatureSelectors.join(',')
      });
      if (requestId !== this.requestId) {
        return;
      }
      const deviceFeaturesFlat = [];
      devices.forEach(device => {
        device.features.forEach(feature => {
          deviceFeaturesFlat.push({ ...feature, device });
        });
      });
      const deviceFeatures = this.sortAndName(deviceFeaturesFlat);
      // values fetched while the websocket is down may already be outdated when it comes back
      this.staleValueSelectors = this.wasDisconnected
        ? new Set(deviceFeatures.map(feature => feature.selector))
        : new Set();
      this.setState({
        deviceFeatures,
        status: RequestStatus.Success
      });
      this.getLastStateChanges(deviceFeatures);
    } catch (e) {
      if (requestId !== this.requestId) {
        return;
      }
      this.setState({
        status: RequestStatus.Error
      });
    }
  };

  // `last_value_changed` is refreshed on every state report, even when the device re-publishes
  // the value it already had, so the real date of the last state change is asked to the server,
  // which reads it from the state history.
  // Only the answer to the latest request is applied, as in getDeviceFeatures: the features of the
  // box may have been fetched again, or the option switched again, while it was on its way.
  getLastStateChanges = async deviceFeatures => {
    this.lastStateChangesRequestId = (this.lastStateChangesRequestId || 0) + 1;
    const lastStateChangesRequestId = this.lastStateChangesRequestId;
    const { requestId } = this;
    const isOutdated = () =>
      requestId !== this.requestId || lastStateChangesRequestId !== this.lastStateChangesRequestId;
    if (!this.props.box.display_last_state_change) {
      return;
    }
    const binarySensorSelectors = deviceFeatures.filter(isBinarySensorFeature).map(feature => feature.selector);
    if (binarySensorSelectors.length === 0) {
      return;
    }
    try {
      const lastStateChanges = await this.props.httpClient.get('/api/v1/device_feature/last_state_changes', {
        device_feature_selectors: binarySensorSelectors.join(',')
      });
      if (isOutdated()) {
        return;
      }
      this.setState(previousState => ({
        lastStateChanges: mergeLastStateChanges(previousState.lastStateChanges, lastStateChanges),
        lastStateChangesError: false
      }));
    } catch (e) {
      console.error(e);
      if (isOutdated()) {
        return;
      }
      // the sensors without a known date say so, instead of looking like the option is off
      this.setState({ lastStateChangesError: true });
    }
  };

  // A state coming from Gladys while a command is on its way is the state to go back to if
  // that command cannot be sent: it is newer than the one displayed before the command.
  keepStateFromGladys = (selector, state) => {
    const pendingCommand = this.pendingCommands.get(selector);
    if (pendingCommand) {
      pendingCommand.stateToGoBackTo = { ...pendingCommand.stateToGoBackTo, ...state };
    }
  };

  updateDeviceStateWebsocket = payload => {
    this.keepStateFromGladys(payload.device_feature_selector, {
      last_value: payload.last_value,
      last_value_changed: payload.last_value_changed
    });
    if (!hasDeviceFeature(this.state.deviceFeatures, payload.device_feature_selector)) {
      return;
    }
    const valueWasStale = this.staleValueSelectors.delete(payload.device_feature_selector);
    // from the state being applied, not from this.state: two states received before the next
    // render (two features of the same box) must not undo one another
    this.setState(({ deviceFeatures, lastStateChanges }) => ({
      deviceFeatures: updateDeviceFeatures(
        deviceFeatures,
        payload.device_feature_selector,
        payload.last_value,
        payload.last_value_changed
      ),
      lastStateChanges: valueWasStale
        ? lastStateChanges
        : getUpdatedLastStateChanges(
            lastStateChanges,
            deviceFeatures,
            payload.device_feature_selector,
            payload.last_value,
            payload.last_value_changed
          )
    }));
  };
  updateDeviceTextWebsocket = payload => {
    this.keepStateFromGladys(payload.device_feature, {
      last_value_string: payload.last_value_string,
      last_value_changed: payload.last_value_changed
    });
    if (!hasDeviceFeature(this.state.deviceFeatures, payload.device_feature)) {
      return;
    }
    this.setState(({ deviceFeatures }) => ({
      deviceFeatures: updateDeviceFeaturesString(
        deviceFeatures,
        payload.device_feature,
        payload.last_value_string,
        payload.last_value_changed
      )
    }));
  };

  setValueDevice = async (deviceFeature, value, options) => {
    await sendDeviceFeatureValue(this.props.httpClient, deviceFeature.selector, value, options);
  };

  changeAllLightsStatusRoom = async () => {
    const newValue = this.getLightStatus() === 0 ? 1 : 0;
    // Foreach device features
    await Promise.map(this.state.deviceFeatures, async feature => {
      const isLightBinary =
        feature.category === DEVICE_FEATURE_CATEGORIES.LIGHT && feature.type === DEVICE_FEATURE_TYPES.LIGHT.BINARY;
      // if device feature is a light, we control it
      if (isLightBinary) {
        return this.updateValue(feature, newValue);
      }
    });
  };

  // What is known of a feature while commands for it are on their way: the state to go back
  // to if one of them cannot be sent, the number of requests not answered yet, and whether a
  // debounced one has not left yet. Several optimistic updates may precede one request (a
  // slider is debounced) and several requests may overlap (two taps on a switch): the state
  // to go back to is the one from before the first of them, or a newer one coming from Gladys,
  // and it is kept until the last of them has settled.
  getPendingCommand = deviceFeature => {
    let pendingCommand = this.pendingCommands.get(deviceFeature.selector);
    if (!pendingCommand) {
      const displayed = this.state.deviceFeatures.find(feature => feature.selector === deviceFeature.selector);
      const { last_value, last_value_string, last_value_changed } = displayed || deviceFeature;
      pendingCommand = {
        stateToGoBackTo: { last_value, last_value_string, last_value_changed },
        requests: 0,
        debounced: false
      };
      this.pendingCommands.set(deviceFeature.selector, pendingCommand);
    }
    return pendingCommand;
  };

  // Resolves with whether the request went through. `speak`: a text to read out loud, a command
  // and not a state, which the feature does not show (MusicPlayNotificationDeviceFeature.jsx).
  updateValue = async (deviceFeature, value, { speak = false } = {}) => {
    const pendingCommand = this.getPendingCommand(deviceFeature);
    pendingCommand.requests += 1;
    pendingCommand.debounced = false;
    if (!speak) {
      const deviceFeatures = updateDeviceFeatures(this.state.deviceFeatures, deviceFeature.selector, value, new Date());
      await this.setState({
        deviceFeatures
      });
    }
    try {
      await this.setValueDevice(deviceFeature, value, { speak });
      return true;
    } catch (e) {
      console.error(e);
      // The request did not go through: the command may not have been sent. Same message as a
      // device Gladys could not drive, with its own cause: DeviceCommandError.jsx says so and
      // puts the widgets back on the state below.
      this.props.session.dispatcher.dispatch(WEBSOCKET_MESSAGE_TYPES.DEVICE.SET_VALUE_ERROR, {
        client_id: COMMAND_CLIENT_ID,
        cause: getCommandNotSentCause(e),
        device_feature_selector: deviceFeature.selector,
        device_feature_name: deviceFeature.name,
        // the name the user reads in the widget
        device_name: deviceFeature.new_label || getDeviceName(deviceFeature.device, deviceFeature),
        value,
        ...(speak ? { speak: true } : {}),
        ...pendingCommand.stateToGoBackTo
      });
      return false;
    } finally {
      pendingCommand.requests -= 1;
      if (pendingCommand.requests === 0 && !pendingCommand.debounced) {
        this.pendingCommands.delete(deviceFeature.selector);
      }
    }
  };

  setValueDeviceDebounce = debounce(this.updateValue.bind(this), 200);

  updateValueWithDebounce = async (deviceFeature, value) => {
    this.getPendingCommand(deviceFeature).debounced = true;
    const deviceFeatures = updateDeviceFeatures(this.state.deviceFeatures, deviceFeature.selector, value, new Date());
    this.setState({
      deviceFeatures
    });
    await this.setValueDeviceDebounce(deviceFeature, value);
  };

  getLightStatus = () => {
    let roomLightStatus = 0;
    this.state.deviceFeatures.forEach(feature => {
      // if it's a light
      const isLight =
        feature.category === DEVICE_FEATURE_CATEGORIES.LIGHT &&
        feature.type === DEVICE_FEATURE_TYPES.LIGHT.BINARY &&
        feature.read_only === false;
      // if it's a light and it's turned on, we consider that the light
      // is on in the room
      if (isLight && feature.last_value === 1) {
        roomLightStatus = 1;
      }
    });
    return roomLightStatus;
  };

  componentDidMount() {
    this.refreshData();
    this.props.session.dispatcher.addListener(
      WEBSOCKET_MESSAGE_TYPES.DEVICE.NEW_STATE,
      this.updateDeviceStateWebsocket
    );
    this.props.session.dispatcher.addListener(
      WEBSOCKET_MESSAGE_TYPES.DEVICE.NEW_STRING_STATE,
      this.updateDeviceTextWebsocket
    );
    this.props.session.dispatcher.addListener('websocket.connected', this.handleWebsocketConnected);
  }

  // The editor writes the box config on every keystroke and every move, and
  // the canvas previews it live: a rename or a reorder only re-labels or
  // re-sorts the features already loaded — a refetch would flash the loading
  // skeleton under the user's finger. Only a different SET of features
  // needs the API.
  applyNamesAndOrder = () => {
    const { deviceFeatures } = this.state;
    if (!deviceFeatures) {
      return;
    }
    this.setState({ deviceFeatures: this.sortAndName(deviceFeatures) });
  };

  componentDidUpdate(previousProps) {
    if (
      get(previousProps, 'box.display_last_state_change') !== get(this.props, 'box.display_last_state_change') &&
      this.state.status === RequestStatus.Success
    ) {
      this.getLastStateChanges(this.state.deviceFeatures);
    }
    // compare the raw props: a box without device_features (a widget just
    // created, or stored that way) would otherwise fall back to a fresh []
    // on both sides, never equal — and applyNamesAndOrder's setState would
    // re-render, and land here again, forever
    if (
      get(previousProps, 'box.device_features') === get(this.props, 'box.device_features') &&
      get(previousProps, 'box.device_feature_names') === get(this.props, 'box.device_feature_names')
    ) {
      return;
    }
    const previousSelectors = get(previousProps, 'box.device_features') || [];
    const selectors = get(this.props, 'box.device_features') || [];
    const sameSet =
      previousSelectors.length === selectors.length &&
      [...previousSelectors].sort().join(',') === [...selectors].sort().join(',');
    if (sameSet && this.state.status === RequestStatus.Success) {
      this.applyNamesAndOrder();
    } else {
      this.refreshData();
    }
  }

  componentWillUnmount() {
    this.props.session.dispatcher.removeListener(
      WEBSOCKET_MESSAGE_TYPES.DEVICE.NEW_STATE,
      this.updateDeviceStateWebsocket
    );
    this.props.session.dispatcher.removeListener(
      WEBSOCKET_MESSAGE_TYPES.DEVICE.NEW_STRING_STATE,
      this.updateDeviceTextWebsocket
    );
    this.props.session.dispatcher.removeListener('websocket.connected', this.handleWebsocketConnected);
  }

  render(props, { deviceFeatures, lastStateChanges, lastStateChangesError, status }) {
    const boxTitle = props.box.name;
    const loading = status === RequestStatus.Getting;
    const roomLightStatus = this.getLightStatus();

    return (
      <DeviceCard
        {...props}
        loading={loading}
        boxTitle={boxTitle}
        deviceFeatures={deviceFeatures}
        lastStateChanges={lastStateChanges}
        lastStateChangesError={lastStateChangesError}
        roomLightStatus={roomLightStatus}
        updateValue={this.updateValue}
        updateValueWithDebounce={this.updateValueWithDebounce}
        changeAllLightsStatusRoom={this.changeAllLightsStatusRoom}
        intl={this.props.intl}
      />
    );
  }
}

export default withIntlAsProp(connect('session,httpClient,user', {})(DevicesComponent));

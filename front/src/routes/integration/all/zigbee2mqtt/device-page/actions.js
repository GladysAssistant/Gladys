import { RequestStatus } from '../../../../../utils/consts';
import update from 'immutability-helper';
import uuid from 'uuid';
import debounce from 'debounce';
import createActionsIntegration from '../../../../../actions/integration';
import createActionsHouse from '../../../../../actions/house';
import getZ2mUrl, { shouldShowZ2mUrlWarning } from '../utils/getZ2mUrl';
import { stripDeviceStatesForSave } from '../../../../../utils/device';
import { getDeviceHealth, getZ2mExternalIds } from '../utils/deviceHealth';

function createActions(store) {
  const integrationActions = createActionsIntegration(store);
  const houseActions = createActionsHouse(store);
  const actions = {
    async getZ2mUrl(state) {
      store.setState({ z2mUrl: undefined, showZ2mUrlWarning: false });
      try {
        const configuration = await state.httpClient.get('/api/v1/service/zigbee2mqtt/setup');
        const hasGatewayClient = state.session.gatewayClient !== undefined;
        const z2mUrl = getZ2mUrl(configuration, hasGatewayClient);
        store.setState({
          z2mUrl,
          showZ2mUrlWarning: shouldShowZ2mUrlWarning(configuration, hasGatewayClient, z2mUrl)
        });
      } catch (e) {
        // z2mUrl stays undefined, link won't be shown
      }
    },
    async getZigbee2mqttDevices(state, take, skip) {
      store.setState({
        getZigbee2mqttStatus: RequestStatus.Getting
      });
      try {
        const options = {
          order_dir: state.getZigbee2mqttOrderDir || 'asc',
          take,
          skip
        };
        if (state.zigbee2mqttSearch && state.zigbee2mqttSearch.length) {
          options.search = state.zigbee2mqttSearch;
        }

        // The status tells whether Zigbee2mqtt told its list of devices (deviceCount), read with it
        const [zigbee2mqttsReceived, discoveredDevices, zigbee2mqttStatus] = await Promise.all([
          state.httpClient.get('/api/v1/service/zigbee2mqtt/device', options),
          state.httpClient.get('/api/v1/service/zigbee2mqtt/discovered', { filter_existing: false }).catch(() => []),
          state.httpClient.get('/api/v1/service/zigbee2mqtt/status').catch(() => null)
        ]);

        const discoveredMap = {};
        discoveredDevices.forEach(d => {
          discoveredMap[d.external_id] = d;
        });
        // Kept beside the devices, not in them: a save replaces a device with what the server answers
        // (docs/specs/mobile-pages/integration-devices.md, E)
        const z2mExternalIds = getZ2mExternalIds(discoveredDevices, zigbee2mqttStatus && zigbee2mqttStatus.deviceCount);
        const deviceHealth = {};

        zigbee2mqttsReceived.forEach(device => {
          deviceHealth[device.external_id] = getDeviceHealth(device, z2mExternalIds);
          const model = device.params && device.params.find(p => p.name === 'model');
          if (model) {
            device.model = model.value;
          }

          const discovered = discoveredMap[device.external_id];
          if (discovered && discovered.ieee_address) {
            device.ieee_address = discovered.ieee_address;
          }
        });

        let zigbee2mqttDevices;
        let zigbee2mqttDeviceHealth;
        if (skip === 0) {
          zigbee2mqttDevices = zigbee2mqttsReceived;
          zigbee2mqttDeviceHealth = deviceHealth;
        } else {
          zigbee2mqttDevices = update(state.zigbee2mqttDevices, {
            $push: zigbee2mqttsReceived
          });
          zigbee2mqttDeviceHealth = { ...state.zigbee2mqttDeviceHealth, ...deviceHealth };
        }
        store.setState({
          zigbee2mqttDevices,
          zigbee2mqttDeviceHealth,
          getZigbee2mqttStatus: RequestStatus.Success
        });
      } catch (e) {
        store.setState({
          philipsHueGetBridgesStatus: RequestStatus.Error,
          getZigbee2mqttStatus: e.message
        });
      }
    },
    addDevice(state) {
      const uniqueId = uuid.v4();
      const zigbee2mqttDevices = update(state.zigbee2mqttDevices, {
        $push: [
          {
            id: uniqueId,
            name: null,
            should_poll: false,
            service_id: state.currentIntegration.id
          }
        ]
      });
      store.setState({
        zigbee2mqttDevices
      });
    },
    updateDeviceField(state, index, field, value) {
      const zigbee2mqttDevices = update(state.zigbee2mqttDevices, {
        [index]: {
          [field]: {
            $set: value
          }
        }
      });
      store.setState({
        zigbee2mqttDevices
      });
    },
    async saveDevice(state, index) {
      const device = state.zigbee2mqttDevices[index];
      const savedDevice = await state.httpClient.post(`/api/v1/device`, stripDeviceStatesForSave(device));
      savedDevice.model = device.model;
      savedDevice.ieee_address = device.ieee_address;
      const zigbee2mqttDevices = update(state.zigbee2mqttDevices, {
        $splice: [[index, 1, savedDevice]]
      });
      store.setState({
        zigbee2mqttDevices
      });
    },
    async deleteDevice(state, index) {
      const device = state.zigbee2mqttDevices[index];
      if (device.created_at) {
        await state.httpClient.delete(`/api/v1/device/${device.selector}`);
      }
      // by identity, in the list as it is now: a search, a sort or another deletion may have
      // replaced the list while this request was pending. A card not saved yet has no
      // external_id, only the id given by addDevice: two of them must not go together
      const isDeleted = device.created_at ? d => d.external_id === device.external_id : d => d.id === device.id;
      store.setState({
        zigbee2mqttDevices: store.getState().zigbee2mqttDevices.filter(d => !isDeleted(d))
      });
    },
    async search(state, e) {
      await store.setState({
        zigbee2mqttSearch: e.target.value
      });
      actions.debouncedGetZigbee2mqttDevices(store.getState(), 20, 0);
    },
    async changeOrderDir(state, e) {
      store.setState({
        getZigbee2mqttOrderDir: e.target.value
      });
      await actions.getZigbee2mqttDevices(store.getState(), 20, 0);
    }
  };
  actions.debouncedGetZigbee2mqttDevices = debounce(actions.getZigbee2mqttDevices, 200);

  return Object.assign({}, integrationActions, houseActions, actions);
}

export default createActions;

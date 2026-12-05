import { RequestStatus } from '../../../../utils/consts';
import update from 'immutability-helper';
import createActionsHouse from '../../../../actions/house';
import createActionsIntegration from '../../../../actions/integration';
import debounce from 'debounce';
import { stripDeviceStatesForSave } from '../../../../utils/device';

function createActions(store) {
  const houseActions = createActionsHouse(store);
  const integrationActions = createActionsIntegration(store);
  const actions = {
    async getXiaomiDevices(state) {
      store.setState({
        getXiaomiDevicesStatus: RequestStatus.Getting
      });
      try {
        const options = {
          order_dir: state.getXiaomiDeviceOrderDir || 'asc'
        };
        if (state.xiaomiDeviceSearch && state.xiaomiDeviceSearch.length) {
          options.search = state.xiaomiDeviceSearch;
        }
        const xiaomiDevices = await state.httpClient.get('/api/v1/service/xiaomi/device', options);

        const xiaomiDevicesMap = new Map();
        xiaomiDevices.forEach(xiaomiDevice => {
          xiaomiDevicesMap.set(xiaomiDevice.external_id, xiaomiDevice);
        });
        store.setState({
          xiaomiDevices,
          xiaomiDevicesMap,
          getXiaomiDevicesStatus: RequestStatus.Success
        });
      } catch (e) {
        store.setState({
          getXiaomiDevicesStatus: RequestStatus.Error
        });
      }
    },
    async saveDevice(state, device) {
      await state.httpClient.post('/api/v1/device', stripDeviceStatesForSave(device));
    },
    async deleteDevice(state, device, index) {
      await state.httpClient.delete(`/api/v1/device/${device.selector}`);
      const newState = update(state, {
        xiaomiDevices: {
          $splice: [[index, 1]]
        }
      });
      store.setState(newState);
    },
    updateDeviceProperty(state, index, property, value) {
      const newState = update(state, {
        xiaomiDevices: {
          [index]: {
            [property]: {
              $set: value
            }
          }
        }
      });
      store.setState(newState);
    },
    async search(state, e) {
      store.setState({
        xiaomiDeviceSearch: e.target.value
      });
      await actions.getXiaomiDevices(store.getState());
    },
    async changeOrderDir(state, e) {
      store.setState({
        getXiaomiDeviceOrderDir: e.target.value
      });
      await actions.getXiaomiDevices(store.getState());
    }
  };
  actions.debouncedSearch = debounce(actions.search, 200);
  return Object.assign({}, houseActions, integrationActions, actions);
}

export default createActions;

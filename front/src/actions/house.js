import { RequestStatus } from '../utils/consts';
import update, { extend } from 'immutability-helper';

extend('$auto', (value, object) => {
  return object ? update(object, value) : update({}, value);
});

import debounce from 'debounce';
import get from 'get-value';
import uuid from 'uuid';

import translations from '../config/i18n';

function sortRoomsInHouses(houses) {
  houses.forEach(house => house.rooms.sort((r1, r2) => r1.name.localeCompare(r2.name)));
}

/**
 * @description Returns the localized name given to a house that was just created,
 * suffixed so that creating several houses in a row doesn't hit the unique
 * name constraint.
 * @param {object} state - Current state.
 * @returns {string} The name of the new house.
 * @example getDefaultHouseName(state);
 */
function getDefaultHouseName(state) {
  // the current locale lives in the user, not at the root of the state
  const language = get(state, 'user.language');
  const dictionary = (language && translations[language]) || translations.en;
  const baseName = get(dictionary, 'housesSettings.defaultNewHouseName') || 'New House';
  const existingNames = (state.houses || []).map(house => house.name);
  if (!existingNames.includes(baseName)) {
    return baseName;
  }
  let index = 2;
  while (existingNames.includes(`${baseName} ${index}`)) {
    index += 1;
  }
  return `${baseName} ${index}`;
}

function createActions(store) {
  // Only the answer of the last list request is shown: the list asked for when the page opens can
  // come back after the search typed meanwhile, and would bring back the houses it hides.
  let lastHousesRequest = 0;
  const actions = {
    async getHouses(state) {
      lastHousesRequest += 1;
      const request = lastHousesRequest;
      store.setState({
        housesGetStatus: RequestStatus.Getting
      });
      const orderDir = state.getHousesOrderDir || 'asc';
      try {
        const params = {
          expand: 'rooms',
          order_dir: orderDir
        };
        if (state.housesSearch && state.housesSearch.length) {
          params.search = state.housesSearch;
        }
        const houses = await state.httpClient.get(`/api/v1/house`, params);
        if (request !== lastHousesRequest) {
          return;
        }
        sortRoomsInHouses(houses);
        store.setState({
          houses,
          housesGetStatus: RequestStatus.Success
        });
      } catch (e) {
        if (request !== lastHousesRequest) {
          return;
        }
        store.setState({
          housesGetStatus: RequestStatus.Error
        });
      }
    },
    // The field holds what is typed at once, only the request waits for the typing to pause: the
    // field is bound to the store, so if the search waited too, a render meanwhile (the houses
    // loaded) would put the field back to the previous search and lose what was typed.
    search(state, e) {
      store.setState({
        housesSearch: e.target.value
      });
      debouncedGetHouses();
    },
    async changeOrderDir(state, e) {
      store.setState({
        getHousesOrderDir: e.target.value
      });
      await actions.getHouses(store.getState());
    },
    updateHouseName(state, name, houseIndex) {
      const newState = update(state, {
        houses: {
          [houseIndex]: {
            name: {
              $set: name
            }
          }
        }
      });
      store.setState(newState);
    },
    updateHouseAlarmCode(state, code, houseIndex) {
      const newState = update(state, {
        houses: {
          [houseIndex]: {
            alarm_code: {
              $set: code
            }
          }
        }
      });
      store.setState(newState);
    },
    updateHouseDelayBeforeArming(state, delayBeforeArming, houseIndex) {
      const newState = update(state, {
        houses: {
          [houseIndex]: {
            alarm_delay_before_arming: {
              $set: parseInt(delayBeforeArming, 10)
            }
          }
        }
      });
      store.setState(newState);
    },
    updateHouseLocation(state, latitude, longitude, houseIndex) {
      const newState = update(state, {
        houses: {
          [houseIndex]: {
            latitude: {
              $set: latitude
            },
            longitude: {
              $set: longitude
            }
          }
        }
      });
      store.setState(newState);
    },
    addRoom(state, name, houseIndex) {
      if (name.length === 0) {
        return null;
      }
      if (state.houses[houseIndex].rooms.find(room => room.name.toLowerCase() === name.toLowerCase())) {
        return null;
      }
      const newRoom = {
        name
      };
      const newState = update(state, {
        houses: {
          [houseIndex]: {
            rooms: {
              $push: [newRoom]
            }
          }
        }
      });
      store.setState(newState);
    },
    removeRoom(state, houseIndex, roomIndex) {
      let action;
      // if the room already exists in DB, we set the flag to "to_delete" true.
      if (state.houses[houseIndex].rooms[roomIndex].id) {
        action = {
          [roomIndex]: {
            to_delete: {
              $set: true
            }
          }
        };
      } else {
        // if not, we remove it
        action = {
          $splice: [[roomIndex, 1]]
        };
      }
      const newState = update(state, {
        houses: {
          [houseIndex]: {
            rooms: action
          }
        }
      });
      store.setState(newState);
    },
    editRoom(state, houseIndex, roomIndex, property, value) {
      const newState = update(state, {
        houses: {
          [houseIndex]: {
            rooms: {
              [roomIndex]: {
                [property]: {
                  $set: value
                },
                to_update: {
                  $set: true
                }
              }
            }
          }
        }
      });
      store.setState(newState);
    },
    addHouse(state) {
      const newState = update(state, {
        houses: {
          $unshift: [
            {
              id: uuid.v4(),
              // a named house from the start: the list shows houses by name,
              // and an empty one would be an unreadable row (and a house the
              // server refuses to save)
              name: getDefaultHouseName(state),
              latitude: null,
              longitude: null,
              rooms: []
            }
          ]
        }
      });
      store.setState(newState);
    },
    async saveHouse(state, houseIndex) {
      const house = state.houses[houseIndex];
      // statuses are keyed by house: a save must not wipe the alert another
      // house is currently displaying, and starting a save clears the
      // previous result of that same house
      store.setState({
        houseUpdateStatus: { ...state.houseUpdateStatus, [house.id]: RequestStatus.Getting }
      });
      try {
        let houseCreatedOrUpdated;

        // if house has property created_at, it means it has been created.
        if (house.created_at) {
          houseCreatedOrUpdated = await state.httpClient.patch(`/api/v1/house/${house.selector}`, house);
        } else {
          houseCreatedOrUpdated = await state.httpClient.post(`/api/v1/house`, house);
        }

        const saveRoom = room => {
          if (room.to_delete) {
            return state.httpClient.delete(`/api/v1/room/${room.selector}`);
          }
          if (!room.id) {
            return state.httpClient.post(`/api/v1/house/${houseCreatedOrUpdated.selector}/room`, room);
          } else if (room.to_update) {
            return state.httpClient.patch(`/api/v1/room/${room.selector}`, { name: room.name });
          }
          return room;
        };
        // The rooms are saved in three passes — deletions, then renames, then creations — and
        // not all at once: the name of a room is unique, and the one a deletion or a rename
        // frees must be free when a new room (or another rename) asks for it.
        const isDeletion = room => Boolean(room.to_delete);
        const isCreation = room => !room.to_delete && !room.id;
        const rooms = new Array(house.rooms.length);
        const savePass = keep =>
          Promise.all(
            house.rooms.map(async (room, index) => {
              if (keep(room)) {
                rooms[index] = await saveRoom(room);
              }
            })
          );
        await savePass(isDeletion);
        await savePass(room => !isDeletion(room) && !isCreation(room));
        await savePass(isCreation);
        const roomsWithoutDeleted = rooms.filter(room => room.selector !== undefined);

        // the state may have moved while the request was in flight (another
        // house added, deleted or saved): apply the result to the current
        // state, on the row holding this house id
        const currentState = store.getState();
        const currentIndex = currentState.houses.findIndex(currentHouse => currentHouse.id === house.id);
        const houseUpdateStatus = {
          ...currentState.houseUpdateStatus,
          [house.id]: RequestStatus.Success,
          // should the server ever answer with another id, the row reads its
          // status under that new id
          [houseCreatedOrUpdated.id]: RequestStatus.Success
        };
        if (currentIndex === -1) {
          store.setState({ houseUpdateStatus });
          return;
        }
        const newState = update(currentState, {
          houses: {
            [currentIndex]: {
              id: {
                $set: houseCreatedOrUpdated.id
              },
              selector: {
                $set: houseCreatedOrUpdated.selector
              },
              rooms: {
                $set: roomsWithoutDeleted
              },
              created_at: {
                $set: houseCreatedOrUpdated.created_at
              }
            }
          },
          houseUpdateStatus: {
            $set: houseUpdateStatus
          }
        });
        store.setState(newState);
      } catch (e) {
        const status = get(e, 'response.status');
        const url = get(e, 'response.config.url');
        let houseStatus = RequestStatus.Error;
        if (status === 409 && url.endsWith('/room')) {
          houseStatus = RequestStatus.RoomConflictError;
        } else if (status === 409) {
          houseStatus = RequestStatus.ConflictError;
        } else if (status === 422 && url.includes('/room')) {
          houseStatus = RequestStatus.RoomValidationError;
        } else if (status === 422) {
          houseStatus = RequestStatus.ValidationError;
        }
        store.setState({
          houseUpdateStatus: { ...store.getState().houseUpdateStatus, [house.id]: houseStatus }
        });
      }
    },
    async deleteHouse(state, houseIndex) {
      const house = state.houses[houseIndex];
      store.setState({
        houseUpdateStatus: { ...state.houseUpdateStatus, [house.id]: RequestStatus.Getting }
      });
      try {
        if (house.created_at && house.selector) {
          await state.httpClient.delete(`/api/v1/house/${house.selector}`);
        }
        const currentState = store.getState();
        const currentIndex = currentState.houses.findIndex(currentHouse => currentHouse.id === house.id);
        const houseUpdateStatus = { ...currentState.houseUpdateStatus, [house.id]: RequestStatus.Success };
        if (currentIndex === -1) {
          store.setState({ houseUpdateStatus });
          return;
        }
        const newState = update(currentState, {
          houses: {
            $splice: [[currentIndex, 1]]
          },
          houseUpdateStatus: {
            $set: houseUpdateStatus
          }
        });
        store.setState(newState);
      } catch (e) {
        store.setState({
          houseUpdateStatus: { ...store.getState().houseUpdateStatus, [house.id]: RequestStatus.Error }
        });
      }
    }
  };
  const debouncedGetHouses = debounce(() => actions.getHouses(store.getState()), 200);
  return actions;
}

export default createActions;

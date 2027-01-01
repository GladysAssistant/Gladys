// Option of the devices widget: under the name of each binary sensor, since when it has been in
// its current state, read from the state history (GET /api/v1/device_feature/last_state_changes)
// and kept up to date by the states the websocket brings.
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import 'dayjs/locale/en';
import 'dayjs/locale/fr';
import 'dayjs/locale/de';
import 'dayjs/locale/es';

dayjs.extend(relativeTime);

describe('Dashboard Devices Box last state change', () => {
  const serverUrl = Cypress.env('serverUrl');
  const DOOR = 'front-door-opening';
  const DOOR_NAME = 'Front door';

  // what RelativeTime displays for this date, in the language of the user
  const since = date =>
    dayjs(date)
      .locale(Cypress.env('language'))
      .fromNow();
  const hoursAgo = hours => new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
  const doorCell = () => cy.contains('td', DOOR_NAME);

  const newState = value =>
    cy.sendWebSocket({
      type: 'device.new-state',
      payload: { device_feature_selector: DOOR, last_value: value, last_value_changed: new Date().toISOString() }
    });

  // the features of the widget, with the value of the door on display
  const devicesRequests = { count: 0 };
  const interceptDevices = doorValues => {
    devicesRequests.count = 0;
    cy.intercept({ method: 'GET', pathname: '/api/v1/device', query: { device_feature_selectors: DOOR } }, req => {
      const { value, delay = 0 } = doorValues[Math.min(devicesRequests.count, doorValues.length - 1)];
      devicesRequests.count += 1;
      // a full answer to rewrite, not a 304 without body
      delete req.headers['if-none-match'];
      req.continue(res => {
        res.body.forEach(device =>
          device.features.forEach(feature => {
            feature.last_value = value;
          })
        );
        res.setDelay(delay);
      });
    });
  };

  // The dashboard, with the socket of the session at hand
  const visitDashboard = () => {
    cy.visit('/dashboard/test', {
      onBeforeLoad(win) {
        const TrackedWebSocket = win.WebSocket;
        win.WebSocket = function WebSocketSpy(...args) {
          const socket = new TrackedWebSocket(...args);
          // (the dev server of the front opens a websocket of its own)
          if (String(args[0]).startsWith(Cypress.env('websocketUrl'))) {
            win.gladysSocket = socket;
          }
          return socket;
        };
      }
    });
  };

  // The websocket drops, and the session opens a new one about a second later. Messages from the
  // server do not reach the sockets of the tests (support/commands.js): Gladys accepting a socket
  // is told here. The first one is accepted before it drops, or the session would take the drop
  // for a refused access token. The new one is accepted once it is open (as in
  // ConnectionLostNotice.cy.js), and the widget, told the connection is back, fetches its features
  // again.
  const dropAndReconnect = () => {
    const accepted = () => cy.sendWebSocket({ type: 'authentication.connected', payload: {} });
    accepted();
    cy.window().then(win => {
      win.lostSocket = win.gladysSocket;
    });
    cy.dropWebSocket();
    cy.window().should(win => {
      expect(win.gladysSocket).not.to.equal(win.lostSocket);
      expect(win.gladysSocket.readyState).to.equal(1);
    });
    accepted();
    cy.wrap(devicesRequests)
      .its('count')
      .should('eq', 2);
  };

  const interceptLastStateChanges = responses => {
    let call = 0;
    cy.intercept({ method: 'GET', pathname: '/api/v1/device_feature/last_state_changes' }, req => {
      req.reply(responses[Math.min(call, responses.length - 1)]);
      call += 1;
    }).as('lastStateChanges');
  };

  beforeEach(() => {
    cy.login();

    cy.request({
      method: 'POST',
      url: `${serverUrl}/api/v1/dashboard`,
      body: {
        name: 'Test',
        type: 'test',
        selector: 'test',
        visibility: 'private',
        boxes: [
          [
            {
              type: 'devices',
              name: 'Doors',
              device_features: [DOOR],
              device_feature_names: [DOOR_NAME],
              display_last_state_change: true
            }
          ],
          [],
          []
        ]
      }
    });

    cy.createDevice(
      {
        name: 'Door sensor',
        external_id: 'door-sensor',
        selector: 'door-sensor',
        features: [
          {
            name: 'Opening',
            category: 'opening-sensor',
            type: 'binary',
            external_id: DOOR,
            selector: DOOR,
            read_only: true,
            keep_history: true,
            has_feedback: false,
            min: 0,
            max: 1
          }
        ]
      },
      'example'
    );
  });

  afterEach(() => {
    cy.deleteDevices('example');
    cy.request({
      method: 'DELETE',
      url: `${serverUrl}/api/v1/dashboard/test`
    });
  });

  it('Should say that no change is recorded for a sensor without any state', () => {
    cy.intercept({ method: 'GET', pathname: '/api/v1/device_feature/last_state_changes' }).as('lastStateChanges');
    cy.visit('/dashboard/test');
    cy.wait('@lastStateChanges')
      .its('response.body')
      .should('deep.equal', { [DOOR]: null });
    doorCell().i18n('dashboard.boxes.devicesInRoom.noLastStateChange');
  });

  it('Should say that the date is unavailable when the history cannot be read', () => {
    interceptLastStateChanges([{ statusCode: 500, body: {} }]);
    cy.visit('/dashboard/test');
    cy.wait('@lastStateChanges');
    doorCell().i18n('dashboard.boxes.devicesInRoom.lastStateChangeError');
  });

  // "No change recorded" may no longer be true after a reconnection: when the history cannot be
  // read again, the caption says so
  it('Should say that the date is unavailable when the history cannot be read again', () => {
    interceptDevices([{ value: 0 }]);
    interceptLastStateChanges([{ [DOOR]: null }, { statusCode: 500, body: {} }]);
    visitDashboard();
    doorCell().i18n('dashboard.boxes.devicesInRoom.noLastStateChange');
    cy.waitForWebSocket();

    dropAndReconnect();
    cy.wait('@lastStateChanges');
    cy.wait('@lastStateChanges');
    doorCell().i18n('dashboard.boxes.devicesInRoom.lastStateChangeError');
    doorCell().should('not.contain', Cypress.env('i18n').dashboard.boxes.devicesInRoom.noLastStateChange);
  });

  it('Should not take a state repeated after a reconnection for a state change', () => {
    const closedSince = hoursAgo(50);
    // opened while the websocket was down
    const openedAt = hoursAgo(5);
    interceptDevices([{ value: 0 }, { value: 1, delay: 1500 }]);
    interceptLastStateChanges([{ [DOOR]: closedSince }, { [DOOR]: openedAt }]);
    visitDashboard();
    doorCell().should('contain', since(closedSince));
    cy.waitForWebSocket();

    // the opening is missed; once the websocket is back, the door reports "open" again before the
    // features of the widget are fetched again
    dropAndReconnect();
    newState(1);
    cy.wait('@lastStateChanges');
    cy.wait('@lastStateChanges');
    doorCell().should('contain', since(openedAt));

    // a change seen from then on is one
    newState(0);
    doorCell().should('contain', since(new Date()));
  });
});

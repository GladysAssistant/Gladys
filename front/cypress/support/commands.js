const get = require('get-value');
const cypressWebSockets = [];

// ***********************************************
// This example commands.js shows you how to
// create various custom commands and overwrite
// existing commands.
//
// For more comprehensive examples of custom
// commands please read more here:
// https://on.cypress.io/custom-commands
// ***********************************************
//
//
// -- This is a parent command --
// Cypress.Commands.add("login", (email, password) => { ... })
//
//
// -- This is a child command --
// Cypress.Commands.add("drag", { prevSubject: 'element'}, (subject, options) => { ... })
//
//
// -- This is a dual command --
// Cypress.Commands.add("dismiss", { prevSubject: 'optional'}, (subject, options) => { ... })
//
//
// -- This will overwrite an existing command --
// Cypress.Commands.overwrite("visit", (originalFn, url, options) => { ... })
Cypress.on('window:before:load', window => {
  const lang = Cypress.env('language');
  Object.defineProperty(window.navigator, 'language', { value: lang });

  // The sockets of the page left, or of a previous test, are not the ones of the page loading. Closed: left open, they
  // add up over the tests of a spec until the browser opens no other one to the server (the 30th test of a spec)
  cypressWebSockets.forEach(ws => ws.close());
  cypressWebSockets.length = 0;

  // Track every WebSocket the app opens so tests can push fake messages with cy.sendWebSocket.
  // The `onmessage` accessor stores the handler WITHOUT wiring it to native events:
  // tests must fully control message delivery, real server pushes would race with the
  // fake ones (e.g. a late Broadlink learn-mode error cancelling a simulated capture).
  // Sockets using addEventListener (like the Vite HMR client) are not affected.
  window.WebSocket = class MockWebSocket extends WebSocket {
    constructor(url, protocols) {
      super(url, protocols);

      this.cypressOnMessage = null;
      cypressWebSockets.push(this);
    }

    get onmessage() {
      return this.cypressOnMessage;
    }

    set onmessage(handler) {
      this.cypressOnMessage = handler;
    }
  };
});

// i18n handler
Cypress.Commands.overwrite('contains', (originalFn, subject, filter, text, options = {}) => {
  // determine if a filter argument was passed
  if (typeof text === 'object') {
    options = text;
    text = filter;
    filter = undefined;
  } else if (text === undefined) {
    text = filter;
    filter = undefined;
  }

  const i18n = Cypress.env('i18n');
  const value = get(i18n, text, { default: text });

  return originalFn(subject, filter, value, options);
});

Cypress.Commands.add('i18n', { prevSubject: 'element' }, (element, labelKey) => {
  const i18n = Cypress.env('i18n');
  const value = get(i18n, labelKey);

  return cy.get(element).should('contain', value);
});

// login
Cypress.Commands.add('login', () => {
  const serverUrl = Cypress.env('serverUrl');
  cy.task('loadVariable', 'tony').then(tony => {
    if (tony && tony.access_token) {
      cy.log(`Uses stored Tony's token`);
      window.localStorage.setItem('user', JSON.stringify(tony));
    } else {
      // Check instance is configured
      cy.request({
        method: 'GET',
        url: `${serverUrl}/api/v1/setup`
      }).then(resp => {
        if (resp.body.account_configured) {
          return cy.onlyLogin();
        }

        return cy.setupAccount();
      });
    }
  });
});

// login
Cypress.Commands.add('onlyLogin', () => {
  const serverUrl = Cypress.env('serverUrl');
  const users = Cypress.env('users');
  const { tony } = users;

  cy.log('Login with Tony');

  cy.request({
    method: 'POST',
    url: `${serverUrl}/api/v1/login`,
    body: {
      email: tony.email,
      password: tony.password
    }
  }).then(resp => {
    const { body } = resp;
    const newUser = { ...tony, ...body };
    window.localStorage.setItem('user', JSON.stringify(newUser));
    return cy.task('storeVariable', { key: 'tony', value: newUser });
  });
});

Cypress.Commands.add('setupAccount', () => {
  const house = Cypress.env('house');
  const serverUrl = Cypress.env('serverUrl');
  const users = Cypress.env('users');
  const language = Cypress.env('language');
  const { tony } = users;

  cy.log('Setup Gladys');

  const userToCreate = {
    ...tony,
    language,
    birthdate: new Date(tony.birthYear, tony.birthMonth - 1, tony.birthDay)
  };

  cy.request({
    method: 'POST',
    url: `${serverUrl}/api/v1/signup`,
    body: userToCreate
  }).then(resp => {
    const { body } = resp;
    const newUser = { ...tony, ...body };

    window.localStorage.setItem('user', JSON.stringify(newUser));
    users.tony = newUser;

    // Create house
    const accessToken = body.access_token;
    cy.request({
      method: 'POST',
      url: `${serverUrl}/api/v1/house`,
      body: house,
      headers: {
        authorization: `Bearer ${accessToken}`
      }
    }).then(resp => {
      cy.request({
        method: 'POST',
        url: `${serverUrl}/api/v1/house/${resp.body.selector}/room`,
        body: house.rooms[0],
        headers: {
          authorization: `Bearer ${accessToken}`
        }
      }).then(res => {
        const house = Cypress.env('house');
        house.rooms[0] = res.body;
        Cypress.env('house', house);
      });
    });
  });
});

// Add bearer to request
Cypress.Commands.overwrite('request', (originalFn, options) => {
  cy.task('loadVariable', 'tony').then(tony => {
    if (tony && tony.access_token) {
      options.headers = { Authorization: `Bearer ${tony.access_token}` };
    }

    return originalFn(options);
  });
});

Cypress.Commands.add('sendWebSocket', payload => {
  // Only target the Gladys websocket: the Vite dev server also opens a websocket
  // (HMR) on the front origin, which must never receive fake Gladys messages.
  const websocketUrl = Cypress.env('websocketUrl');
  cypressWebSockets
    .filter(ws => ws.url && ws.url.startsWith(websocketUrl) && typeof ws.onmessage === 'function')
    .forEach(ws => ws.onmessage({ data: JSON.stringify(payload) }));
});

// The Gladys websocket closes on its own (Gladys restarts, the network drops): the session
// reconnects as it does after a real loss.
Cypress.Commands.add('dropWebSocket', () => {
  const websocketUrl = Cypress.env('websocketUrl');
  cypressWebSockets
    .filter(ws => ws.url && ws.url.startsWith(websocketUrl) && typeof ws.onclose === 'function')
    .forEach(ws => ws.onclose({ code: 1006, reason: '' }));
});

// Until the app listens on the Gladys websocket: for a message pushed while the
// requests of the page are still waiting for their answer.
Cypress.Commands.add('waitForWebSocket', () => {
  const websocketUrl = Cypress.env('websocketUrl');
  cy.wrap(cypressWebSockets).should(websockets => {
    const listening = websockets.some(
      ws => ws.url && ws.url.startsWith(websocketUrl) && typeof ws.onmessage === 'function'
    );
    expect(listening).to.equal(true);
  });
});

// Clean all devices according to a single service
Cypress.Commands.add('deleteDevices', service => {
  // Reset all Bluetooth devices
  const serverUrl = Cypress.env('serverUrl');
  cy.request({
    method: 'GET',
    url: `${serverUrl}/api/v1/device`,
    query: {
      service
    }
  }).then(res => {
    const devices = res.body;
    cy.wrap(devices).each(device =>
      cy.request({
        method: 'DELETE',
        url: `${serverUrl}/api/v1/device/${device.selector}`
      })
    );
  });
});

// Create device for a service
Cypress.Commands.add('createDevice', (device, service) => {
  const serverUrl = Cypress.env('serverUrl');

  // Get service
  cy.request({
    method: 'GET',
    url: `${serverUrl}/api/v1/service/${service}`
  }).then(res => {
    const { id: serviceId } = res.body;
    const deviceWithService = { ...device, service_id: serviceId };
    cy.request({
      method: 'POST',
      url: `${serverUrl}/api/v1/device`,
      body: deviceWithService
    });
  });
});

// Integration widget on the dashboard (docs/specs/external-integrations/
// capabilities/dashboard-widgets.md). The integration itself is stubbed (it
// would need an installed Docker container): the widget list and the content
// route are intercepted, everything else is the real app — the editor, the
// picker tile, the settings form, the card and its states.
const SELECTOR = 'ext-dev-roborock';
const WIDGET_KEY = 'vacuum';

const buildWidget = status => ({
  integration_selector: SELECTOR,
  integration_name: 'Roborock Demo',
  integration_status: status,
  key: WIDGET_KEY,
  label: { en: 'Vacuum', fr: 'Aspirateur' },
  description: { en: 'State of the robot.' },
  icon: 'wind',
  settings: [
    {
      key: 'mode',
      type: 'select',
      label: { en: 'Display mode' },
      default: 'compact',
      options: [
        { value: 'compact', label: { en: 'Compact' } },
        { value: 'full', label: { en: 'Full' } }
      ]
    }
  ]
});

const CONTENT = {
  expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  content: {
    version: 1,
    components: [
      // declared out of order on purpose: the card imposes the canonical slots
      { type: 'button', label: 'Start', style: 'primary', action: { key: 'start', params: {}, confirm: false } },
      { type: 'status', items: [{ label: 'State', value: 'Docked', color: 'success' }] },
      { type: 'value', value: 82, unit: '%', label: 'Battery', icon: 'battery' },
      { type: 'text', variant: 'heading', text: 'Living room' }
    ]
  }
};

const CONTENT_URL = `**/api/v1/external_integration/${SELECTOR}/widget/${WIDGET_KEY}/content*`;

const createDashboard = boxes =>
  cy
    .request({
      method: 'POST',
      url: `${Cypress.env('serverUrl')}/api/v1/dashboard`,
      body: {
        name: 'Widget test',
        type: 'main',
        visibility: 'private',
        boxes: [{ columns: [boxes, [], []] }]
      }
    })
    .its('body.selector');

describe('Dashboard integration widget box', () => {
  let dashboardSelector;

  beforeEach(() => {
    cy.login();
  });

  afterEach(() => {
    if (dashboardSelector) {
      cy.request({
        method: 'DELETE',
        url: `${Cypress.env('serverUrl')}/api/v1/dashboard/${dashboardSelector}`
      });
      dashboardSelector = null;
    }
  });

  it('lists the widget in the picker, renders its settings form and the canonical slots', () => {
    cy.intercept('GET', '**/api/v1/external_integration/widget', [buildWidget('RUNNING')]).as('getWidgets');
    cy.intercept('GET', CONTENT_URL, CONTENT).as('getContent');
    createDashboard([]).then(selector => {
      dashboardSelector = selector;
      cy.visit(`/dashboard/${selector}/edit`);
    });
    cy.contains('.btn-primary', 'dashboard.addBoxButton').click();
    cy.wait('@getWidgets');
    // the tile comes after the core tiles, under its own heading, with the
    // integration as caption
    cy.get('[data-cy="select-box-type-integrations"]').i18n('dashboard.selectBoxTypeIntegrationSection');
    cy.get(`[data-cy="box-type-external-widget-${SELECTOR}-${WIDGET_KEY}"]`)
      .should('contain', 'Vacuum')
      .and('contain', 'Roborock Demo')
      .click();
    // the settings form is the shared config_schema engine
    cy.get('[data-cy="external-widget-settings"] select').select('full');
    cy.get('[data-cy="external-widget-name"]').type('Robot');
    // the card renders live in the editor canvas, in the canonical order:
    // header, tiles, status, buttons — whatever the order of the content
    // the card may have pulled once with the default setting before the
    // select: the last pull carries the chosen one
    cy.wait('@getContent');
    cy.get('@getContent.all').should(calls => {
      expect(decodeURIComponent(calls[calls.length - 1].request.url)).to.include('"mode":"full"');
    });
    cy.get('[data-cy="external-widget-box"]').within(() => {
      cy.contains('Robot');
      cy.contains('Living room');
      cy.contains('Battery');
      cy.contains('Docked');
      cy.get('[data-cy="external-widget-action-start"]').should('exist');
      cy.get('[data-cy="external-widget-action-start"]').then($button => {
        cy.contains('Living room').then($heading => {
          expect($heading[0].compareDocumentPosition($button[0]) & Node.DOCUMENT_POSITION_FOLLOWING).to.be.ok;
        });
      });
    });
    cy.intercept('PATCH', '**/api/v1/dashboard/*').as('saveDashboard');
    cy.contains('.btn-outline-primary', 'dashboard.editDashboardSaveButton').click();
    cy.wait('@saveDashboard')
      .its('request.body.boxes.0.columns.0.0')
      .should('deep.equal', {
        type: 'external-widget',
        integration: SELECTOR,
        widget: WIDGET_KEY,
        name: 'Robot',
        settings: { mode: 'full' }
      });
  });

  it('names the series of a device-bound chart as the widget asks, else as the feature', () => {
    cy.intercept('GET', '**/api/v1/external_integration/widget', [buildWidget('RUNNING')]);
    cy.intercept('GET', CONTENT_URL, {
      ...CONTENT,
      content: {
        version: 1,
        components: [
          {
            type: 'chart',
            device_features: ['ext:room', 'ext:target', 'ext:fan'],
            device_feature_selectors: ['widget-room', 'widget-target', 'widget-fan'],
            interval: 'last-day',
            // no name for the third series: it keeps the feature's
            series_names: [
              { en: 'Living room temp.', fr: 'Temp. salon' },
              { en: 'Setpoint', fr: 'Consigne' }
            ]
          }
        ]
      }
    }).as('getContent');
    cy.intercept('GET', '**/api/v1/device?device_feature_selectors=*', [
      {
        name: 'Living room',
        features: [{ selector: 'widget-room' }, { selector: 'widget-target' }, { selector: 'widget-fan' }]
      }
    ]);
    const now = Date.now();
    const values = [
      { created_at: new Date(now - 60 * 60 * 1000).toISOString(), value: 19 },
      { created_at: new Date(now).toISOString(), value: 19.5 }
    ];
    cy.intercept('GET', '**/api/v1/device_feature/aggregated_states*', [
      { device: { name: 'Living room' }, deviceFeature: { name: 'Room temperature' }, values },
      { device: { name: 'Living room' }, deviceFeature: { name: 'Temperature' }, values },
      { device: { name: 'Living room' }, deviceFeature: { name: 'Fan speed' }, values }
    ]).as('getStates');
    createDashboard([{ type: 'external-widget', integration: SELECTOR, widget: WIDGET_KEY }]).then(selector => {
      dashboardSelector = selector;
      cy.visit(`/dashboard/${selector}`);
    });
    cy.wait('@getStates');
    cy.get('[data-cy="external-widget-box"] .apexcharts-legend-text').should($texts => {
      expect($texts.toArray().map(element => element.textContent)).to.deep.equal([
        'Living room temp.',
        'Setpoint',
        'Fan speed'
      ]);
    });
  });

  it('shows markup in series names as plain text, on both chart forms', () => {
    const keys = [WIDGET_KEY, 'inline_chart'];
    cy.intercept(
      'GET',
      '**/api/v1/external_integration/widget',
      keys.map(key => ({ ...buildWidget('RUNNING'), key }))
    );
    cy.intercept('GET', CONTENT_URL, {
      ...CONTENT,
      content: {
        version: 1,
        components: [
          {
            type: 'chart',
            device_features: ['ext:room', 'ext:target'],
            device_feature_selectors: ['widget-room', 'widget-target'],
            interval: 'last-day',
            series_names: ['<b>Room</b>', 'Setpoint & co']
          }
        ]
      }
    });
    const now = Date.now();
    const points = [
      { t: new Date(now - 60 * 60 * 1000).toISOString(), v: 1 },
      { t: new Date(now).toISOString(), v: 2 }
    ];
    cy.intercept('GET', `**/api/v1/external_integration/${SELECTOR}/widget/inline_chart/content*`, {
      ...CONTENT,
      content: {
        version: 1,
        components: [
          {
            type: 'chart',
            series: [
              { name: '<img src=x>', points },
              { name: 'Plain', points }
            ]
          }
        ]
      }
    });
    cy.intercept('GET', '**/api/v1/device?device_feature_selectors=*', [
      { name: 'Living room', features: [{ selector: 'widget-room' }, { selector: 'widget-target' }] }
    ]);
    const values = points.map(point => ({ created_at: point.t, value: point.v }));
    cy.intercept('GET', '**/api/v1/device_feature/aggregated_states*', [
      { deviceFeature: { name: 'Room temperature' }, values },
      { deviceFeature: { name: 'Temperature' }, values }
    ]).as('getStates');
    createDashboard(keys.map(widget => ({ type: 'external-widget', integration: SELECTOR, widget }))).then(selector => {
      dashboardSelector = selector;
      cy.visit(`/dashboard/${selector}`);
    });
    cy.wait('@getStates');
    cy.get('[data-cy="external-widget-box"] .apexcharts-legend-text').should($texts => {
      expect($texts.toArray().map(element => element.textContent)).to.have.members([
        '<b>Room</b>',
        'Setpoint & co',
        '<img src=x>',
        'Plain'
      ]);
      // shown as text, never parsed into elements
      expect($texts.find('b, img')).to.have.length(0);
    });
  });

  it('keeps danger and active button icons in their semantic colors in light and dark mode', () => {
    const components = [
      ...CONTENT.content.components.filter(component => component.type === 'button'),
      { type: 'button', label: 'Stop', icon: 'x', style: 'danger', action: { key: 'stop' } },
      { type: 'button', label: 'Active secondary', icon: 'zap', device_feature_selector: 'widget-power', value: 1 },
      {
        type: 'button',
        label: 'Active primary',
        icon: 'zap',
        style: 'primary',
        device_feature_selector: 'widget-power',
        value: 1
      },
      {
        type: 'button',
        label: 'Active danger',
        icon: 'zap',
        style: 'danger',
        device_feature_selector: 'widget-power',
        value: 1
      },
      { type: 'button', label: 'Neutral', icon: 'pause', action: { key: 'pause' } }
    ];
    // Each real widget may contain at most four buttons.
    const keys = [WIDGET_KEY, 'more_colors'];
    cy.intercept(
      'GET',
      '**/api/v1/external_integration/widget',
      keys.map(key => ({ ...buildWidget('RUNNING'), key }))
    );
    keys.forEach((key, index) => {
      cy.intercept('GET', `**/api/v1/external_integration/${SELECTOR}/widget/${key}/content*`, {
        ...CONTENT,
        content: { version: 1, components: components.slice(index * 4, (index + 1) * 4) }
      }).as(`getColors${index}`);
    });
    cy.intercept('GET', '**/api/v1/device?device_feature_selectors=*', [
      { name: 'Widget device', features: [{ selector: 'widget-power', last_value: 1 }] }
    ]).as('getFeatures');
    createDashboard(keys.map(widget => ({ type: 'external-widget', integration: SELECTOR, widget }))).then(selector => {
      dashboardSelector = selector;
      cy.visit(`/dashboard/${selector}`);
    });
    cy.wait(['@getColors0', '@getColors1']);
    cy.wait('@getFeatures');
    cy.get('.glass-theme').should('exist');
    [false, true].forEach(dark => {
      cy.document().then(document => {
        document.documentElement.classList.toggle('dark-mode', dark);
        document.body.classList.toggle('dark-mode', dark);
      });
      const inversion = 'invert(1) hue-rotate(180deg)';
      cy.get('html').should('have.css', 'filter', dark ? inversion : 'none');
      [
        ['Start', 'rgb(255, 255, 255)'],
        ['Stop', 'rgb(212, 89, 63)'],
        ['Active secondary', 'rgb(46, 143, 91)'],
        ['Active primary', 'rgb(46, 143, 91)'],
        ['Active danger', 'rgb(46, 143, 91)']
      ].forEach(([label, color]) => {
        cy.get('[data-cy="external-widget-box"]')
          .contains('button', label)
          .should($button => {
            const button = $button[0];
            const { getComputedStyle } = button.ownerDocument.defaultView;
            expect(getComputedStyle(button).color, `${label} text`).to.equal(color);
            expect(getComputedStyle(button.querySelector('i')).color, `${label} icon`).to.equal(color);
            expect(getComputedStyle(button).filter, `${label} filter`).to.equal(
              dark && label === 'Start' ? inversion : 'none'
            );
            expect(getComputedStyle(button.querySelector('i')).filter, `${label} icon filter`).to.equal('none');
            if (label.startsWith('Active')) {
              expect(getComputedStyle(button).backgroundColor, `${label} background`).to.equal('rgb(222, 240, 226)');
            }
          });
      });
      cy.get('[data-cy="external-widget-box"]')
        .contains('button', 'Neutral')
        .find('i')
        .should('have.css', 'color', 'rgb(61, 109, 240)');
    });
  });

  it('puts the labels of two chart markers close in time on two lines', () => {
    // an event a minute before the "now" line, on a four-hour curve: both
    // labels on the top edge, the second covered the first at any card width
    const now = Date.now();
    const points = [4, 3, 2, 1, 0].map((hoursAgo, index) => ({
      t: new Date(now - hoursAgo * 60 * 60 * 1000).toISOString(),
      v: index
    }));
    cy.intercept('GET', '**/api/v1/external_integration/widget', [buildWidget('RUNNING')]).as('getWidgets');
    cy.intercept('GET', CONTENT_URL, {
      expires_at: new Date(now + 60 * 60 * 1000).toISOString(),
      content: {
        version: 1,
        components: [
          {
            type: 'chart',
            series: [{ name: 'Sky', points }],
            annotations: [{ t: new Date(now - 60 * 1000).toISOString(), label: 'Dark sky', color: 'primary' }],
            now_marker: true
          }
        ]
      }
    }).as('getContent');
    createDashboard([{ type: 'external-widget', integration: SELECTOR, widget: WIDGET_KEY }]).then(selector => {
      dashboardSelector = selector;
      cy.visit(`/dashboard/${selector}`);
    });
    cy.wait('@getContent');
    cy.get('[data-cy="external-widget-box"] .apexcharts-xaxis-annotations text')
      .should('have.length', 2)
      .then($labels => {
        const [first, second] = [...$labels].map(label => label.getBoundingClientRect());
        const horizontalOverlap = first.left < second.right && second.left < first.right;
        const verticalOverlap = first.top < second.bottom && second.top < first.bottom;
        expect(horizontalOverlap && verticalOverlap).to.equal(false);
      });
  });

  it('shows a stopped integration as stopped, without fetching any content', () => {
    cy.intercept('GET', '**/api/v1/external_integration/widget', [buildWidget('STOPPED')]).as('getWidgets');
    cy.intercept('GET', CONTENT_URL, cy.spy().as('contentRequest'));
    createDashboard([{ type: 'external-widget', integration: SELECTOR, widget: WIDGET_KEY }]).then(selector => {
      dashboardSelector = selector;
      cy.visit(`/dashboard/${selector}`);
    });
    cy.wait('@getWidgets');
    cy.get('[data-cy="external-widget-state"]').i18n('dashboard.boxes.external-widget.stopped');
    cy.get('@contentRequest').should('not.have.been.called');
  });

  // The widget-updated and DEVICE.NEW_STATE events sent while the live
  // connection was down are lost: once it is back, the card pulls its content
  // and its device states again, without reloading the page.
  //
  // The websocket of the tests delivers no message by itself
  // (support/commands.js): the session is authenticated when the test says so.
  // After a loss the session opens a new socket about a second later, and the
  // test waits for it before authenticating it.
  describe('when the live connection comes back', () => {
    const authenticated = () => cy.sendWebSocket({ type: 'authentication.connected', payload: {} });

    // keeps the socket of the session at hand, to tell the new one from the lost one
    const visitDashboard = selector =>
      cy.visit(`/dashboard/${selector}`, {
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

    const loseTheLiveConnection = () => {
      cy.window().then(win => {
        win.lostSocket = win.gladysSocket;
      });
      cy.dropWebSocket();
    };

    const reconnected = () =>
      cy.window().should(win => {
        expect(win.gladysSocket).not.to.equal(win.lostSocket);
        expect(win.gladysSocket.readyState).to.equal(1);
      });

    const contentWithState = state => ({
      expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      content: {
        version: 1,
        components: [
          { type: 'gauge', device_feature_selector: 'roborock-battery', label: 'Battery' },
          { type: 'status', items: [{ label: 'State', value: state, color: 'success' }] }
        ]
      }
    });

    it('pulls the content and the device states again, the current content staying on screen meanwhile', () => {
      // what the card was doing when each content request left
      const contentRequests = [];
      let moment = 'mount';
      let battery = 40;
      cy.intercept('GET', '**/api/v1/external_integration/widget', [buildWidget('RUNNING')]);
      cy.intercept('GET', CONTENT_URL, req => {
        contentRequests.push(moment);
        // the content pulled again comes late: the card must not go blank meanwhile
        req.reply({
          body: contentWithState(moment === 'mount' ? 'Docked' : 'Cleaning'),
          delay: moment === 'mount' ? 0 : 1000
        });
      }).as('getContent');
      cy.intercept('GET', '**/api/v1/device?device_feature_selectors=*', req => {
        req.reply([{ name: 'Robot', features: [{ selector: 'roborock-battery', last_value: battery }] }]);
      }).as('getFeatures');
      createDashboard([{ type: 'external-widget', integration: SELECTOR, widget: WIDGET_KEY }]).then(selector => {
        dashboardSelector = selector;
        visitDashboard(selector);
      });
      cy.wait('@getContent');
      cy.wait('@getFeatures');
      cy.get('[data-cy="external-widget-box"]')
        .should('contain', 'Docked')
        .and('contain', '40');

      // the first connection of the page: the card has just pulled its content
      cy.then(() => {
        moment = 'first connection';
      });
      authenticated();

      // the screen sleeps, the robot leaves its dock meanwhile, the screen wakes up
      loseTheLiveConnection();
      reconnected();
      cy.then(() => {
        moment = 'reconnection';
        battery = 75;
      });
      authenticated();

      cy.wrap(contentRequests).should('deep.equal', ['mount', 'reconnection']);
      cy.get('[data-cy="external-widget-box"]')
        .should('contain', 'Docked')
        .find('.dimmer')
        .should('not.exist');
      cy.get('[data-cy="external-widget-box"]')
        .should('contain', 'Cleaning')
        .and('contain', '75');
      // the same page: nothing reloaded it
      cy.window()
        .its('lostSocket')
        .should('exist');
    });

    it('pulls nothing when the integration stopped meanwhile', () => {
      let status = 'RUNNING';
      cy.intercept('GET', '**/api/v1/external_integration/widget', req => {
        req.reply([buildWidget(status)]);
      }).as('getWidgets');
      cy.intercept('GET', CONTENT_URL, contentWithState('Docked')).as('getContent');
      createDashboard([{ type: 'external-widget', integration: SELECTOR, widget: WIDGET_KEY }]).then(selector => {
        dashboardSelector = selector;
        visitDashboard(selector);
      });
      cy.wait('@getWidgets');
      cy.wait('@getContent');
      authenticated();

      loseTheLiveConnection();
      reconnected();
      cy.then(() => {
        status = 'STOPPED';
      });
      authenticated();

      cy.wait('@getWidgets');
      cy.get('[data-cy="external-widget-state"]').i18n('dashboard.boxes.external-widget.stopped');
      cy.get('@getContent.all').should('have.length', 1);
    });
  });

  it('shows the not-installed, settings, unavailable and newer-Gladys states', () => {
    cy.intercept('GET', '**/api/v1/external_integration/widget', []).as('getWidgets');
    createDashboard([{ type: 'external-widget', integration: SELECTOR, widget: WIDGET_KEY }]).then(selector => {
      dashboardSelector = selector;
      cy.visit(`/dashboard/${selector}`);
    });
    cy.wait('@getWidgets');
    cy.get('[data-cy="external-widget-state"]').i18n('dashboard.boxes.external-widget.notInstalled');

    cy.intercept('GET', '**/api/v1/external_integration/widget', [buildWidget('RUNNING')]).as('getWidgetsRunning');
    cy.intercept('GET', CONTENT_URL, { statusCode: 422, body: { properties: 'settings.mode: must be one of' } }).as(
      'getContent422'
    );
    cy.reload();
    cy.wait('@getContent422');
    cy.get('[data-cy="external-widget-state"]').i18n('dashboard.boxes.external-widget.checkSettings');
    cy.get('[data-cy="external-widget-state"]').should('contain', 'settings.mode');

    cy.intercept('GET', CONTENT_URL, {
      statusCode: 400,
      body: { message: 'REQUEST_TO_THIRD_PARTY_FAILED', error: 'API key invalid' }
    }).as('getContent400');
    cy.reload();
    cy.wait('@getContent400');
    cy.get('[data-cy="external-widget-state"]').i18n('dashboard.boxes.external-widget.unavailable');
    cy.get('[data-cy="external-widget-state"]').should('contain', 'API key invalid');

    cy.intercept('GET', CONTENT_URL, {
      statusCode: 400,
      body: { message: 'WIDGET_CONTENT_VERSION_UNSUPPORTED' }
    }).as('getContentVersion');
    cy.reload();
    cy.wait('@getContentVersion');
    cy.get('[data-cy="external-widget-state"]').i18n('dashboard.boxes.external-widget.needsNewerGladys');
  });

  it('posts a widget action and shows the integration message', () => {
    cy.intercept('GET', '**/api/v1/external_integration/widget', [buildWidget('DEGRADED')]).as('getWidgets');
    cy.intercept('GET', CONTENT_URL, CONTENT).as('getContent');
    cy.intercept('POST', `**/api/v1/external_integration/${SELECTOR}/widget/${WIDGET_KEY}/action/start`, {
      message: { en: 'Cleaning started' }
    }).as('runAction');
    createDashboard([{ type: 'external-widget', integration: SELECTOR, widget: WIDGET_KEY }]).then(selector => {
      dashboardSelector = selector;
      cy.visit(`/dashboard/${selector}`);
    });
    // a degraded integration still serves content, with its badge on the card
    cy.wait('@getWidgets');
    cy.wait('@getContent');
    cy.get('[data-cy="external-widget-box"]').i18n('integration.externalIntegration.status.DEGRADED');
    cy.get('[data-cy="external-widget-action-start"]').click();
    cy.wait('@runAction')
      .its('request.body')
      .should('deep.equal', { settings: {} });
    cy.get('[data-cy="external-widget-action-message"]').should('contain', 'Cleaning started');
  });

  it('opens the form of an action declaring fields, posts the typed values and shows a refused value', () => {
    const delivery = {
      type: 'button',
      label: 'Pallet delivered',
      icon: 'truck',
      action: {
        key: 'delivery',
        params: {},
        confirm: false,
        fields: [
          { key: 'bags', type: 'number', required: true, min: 1, max: 200, default: 72, label: { en: 'Bags' } },
          { key: 'price_per_bag', type: 'number', required: true, min: 0, default: 7.3, label: { en: 'Price per bag' } }
        ]
      }
    };
    const start = { type: 'button', label: 'Start', action: { key: 'start', params: {}, confirm: false } };
    const formContent = { ...CONTENT, content: { version: 1, components: [delivery, start] } };
    const actionUrl = `**/api/v1/external_integration/${SELECTOR}/widget/${WIDGET_KEY}/action/delivery`;
    cy.intercept('GET', '**/api/v1/external_integration/widget', [buildWidget('RUNNING')]).as('getWidgets');
    cy.intercept('GET', CONTENT_URL, formContent).as('getContent');
    cy.intercept('POST', actionUrl, {
      statusCode: 422,
      body: { properties: 'values.price_per_bag: must be <= 50' }
    }).as('refusedAction');
    createDashboard([{ type: 'external-widget', integration: SELECTOR, widget: WIDGET_KEY }]).then(selector => {
      dashboardSelector = selector;
      cy.visit(`/dashboard/${selector}`);
    });
    cy.wait('@getWidgets');
    cy.wait('@getContent');
    cy.intercept('POST', `**/api/v1/external_integration/${SELECTOR}/widget/${WIDGET_KEY}/action/start`, {
      message: null
    }).as('runStart');
    // nothing to type on the card at rest: the form opens on a tap, pre-filled
    cy.get('[data-cy="external-widget-action-form-delivery"]').should('not.exist');
    cy.get('[data-cy="external-widget-action-delivery"]').click();
    cy.get('[data-cy="external-widget-action-form-delivery"]').should('exist');
    // another action runs right away and closes the unrelated form
    cy.get('[data-cy="external-widget-action-start"]').click();
    cy.wait('@runStart');
    cy.get('[data-cy="external-widget-action-form-delivery"]').should('not.exist');
    cy.get('[data-cy="external-widget-action-delivery"]').click();
    cy.get('[data-cy="external-widget-action-delivery"]').should('have.attr', 'aria-expanded', 'true');
    cy.get('[data-cy="external-widget-action-form-delivery"] input[id$="_bags"]').should('have.value', '72');
    cy.get('[data-cy="external-widget-action-form-delivery"] input[id$="_price_per_bag"]').should('have.value', '7.3');
    cy.get('[data-cy="external-widget-action-form-delivery"] input[id$="_price_per_bag"]').clear();
    cy.get('[data-cy="external-widget-action-form-delivery"] input[id$="_price_per_bag"]').type('60');
    cy.get('[data-cy="external-widget-action-form-delivery"] button[type="submit"]').click();
    cy.wait('@refusedAction')
      .its('request.body')
      .should('deep.equal', { settings: {}, values: { bags: 72, price_per_bag: 60 } });
    // the refusal of the core stays in the open form
    cy.get('[data-cy="external-widget-action-form-error"]').should('contain', 'Price per bag');
    cy.get('[data-cy="external-widget-action-form-error"]').should('not.contain', 'values.price_per_bag');
    cy.intercept('POST', actionUrl, { message: { en: '72 bags recorded' } }).as('runAction');
    // a decimal value is accepted by the number input
    cy.get('[data-cy="external-widget-action-form-delivery"] input[id$="_price_per_bag"]').clear();
    cy.get('[data-cy="external-widget-action-form-delivery"] input[id$="_price_per_bag"]').type('6.95');
    cy.get('[data-cy="external-widget-action-form-delivery"] button[type="submit"]').click();
    cy.wait('@runAction')
      .its('request.body')
      .should('deep.equal', { settings: {}, values: { bags: 72, price_per_bag: 6.95 } });
    cy.get('[data-cy="external-widget-action-form-delivery"]').should('not.exist');
    cy.get('[data-cy="external-widget-action-message"]').should('contain', '72 bags recorded');
  });
});

// Matter settings page: the nodes as the user knows them, the sheet of a node and its actions, and the
// endpoint and cluster tree in expert mode (server/services/matter/docs/names-and-nodes.md)
describe('Matter settings', () => {
  const serverUrl = Cypress.env('serverUrl');
  const api = path => `${serverUrl}/api/v1/service/matter${path}`;

  const plugNode = {
    node_id: '1',
    name: 'Living room plug',
    is_connected: true,
    status: 'connected',
    available: true,
    last_contact: new Date().toISOString(),
    unreachable_device_paths: [],
    network_type: 'wifi',
    gladys_devices: [
      { name: 'Living room plug – Outlet 1', selector: 'outlet-1', external_id: 'matter:1:1' },
      { name: 'Living room plug – Outlet 2', selector: 'outlet-2', external_id: 'matter:1:2' }
    ],
    node_information: {
      vendor_name: 'Gladys Labs',
      product_name: 'Power strip',
      vendor_id: 65521,
      product_id: 32768,
      node_label: 'Living room plug',
      software_version: '2.4.1'
    }
  };
  const sensorNode = {
    node_id: '2',
    name: null,
    is_connected: false,
    status: 'disconnected',
    available: false,
    last_contact: null,
    unreachable_device_paths: [],
    network_type: 'thread',
    gladys_devices: [],
    node_information: { vendor_name: 'Gladys Labs', product_name: 'T/H sensor', vendor_id: 65521, product_id: 2 }
  };
  const plugDetails = {
    node_id: '1',
    name: 'Living room plug',
    status: 'connected',
    available: true,
    since: new Date().toISOString(),
    last_contact: new Date().toISOString(),
    live: true,
    information: {
      vendor_name: 'Gladys Labs',
      vendor_id: 65521,
      product_name: 'Power strip',
      product_id: 32768,
      node_label: 'Living room plug',
      serial_number: 'SN-0001',
      hardware_version: 'B',
      software_version: '2.4.1'
    },
    network: {
      type: 'wifi',
      power_source: 'mains',
      rssi: -58,
      signal_quality: 'excellent',
      thread_role: null,
      thread_channel: null,
      ip_addresses: ['192.168.1.20']
    },
    controllers: [
      { fabric_index: 1, label: 'Gladys Assistant', vendor_id: 65521, vendor_name: null, is_gladys: true },
      { fabric_index: 2, label: null, vendor_id: 4937, vendor_name: 'Apple', is_gladys: false }
    ],
    gladys_devices: [
      {
        name: 'Living room plug – Outlet 1',
        selector: 'outlet-1',
        device_path: '1',
        available: true,
        unavailable_reason: null
      },
      {
        name: 'Living room plug – Outlet 2',
        selector: 'outlet-2',
        device_path: '2',
        available: true,
        unavailable_reason: null
      }
    ],
    bridged_devices: [],
    capabilities: { identify: true, share: true }
  };

  beforeEach(() => {
    // Cypress clears the local storage between tests: the expert mode starts off
    cy.login();
    cy.intercept({ method: 'GET', url: api('/variable/MATTER_ENABLED') }, { body: { value: 'true' } });
    cy.intercept({ method: 'GET', url: api('/ipv6') }, { body: { has_ipv6: true, ipv6_interfaces: [] } });
    cy.intercept({ method: 'GET', url: api('/node?*') }, req => {
      const withClusters = req.query.with_clusters === 'true';
      req.reply({
        body: [plugNode, sensorNode].map(node =>
          withClusters
            ? {
                ...node,
                devices: [
                  {
                    name: 'MA-onoffpluginunit',
                    number: '1',
                    cluster_clients: [
                      { id: '6', name: 'OnOff', attributes: ['onOff'], commands: ['on'], all_keys: [] }
                    ],
                    child_endpoints: []
                  }
                ]
              }
            : node
        )
      });
    }).as('getNodes');
    cy.intercept({ method: 'GET', url: api('/node/1') }, { body: plugDetails }).as('getDetails');
  });

  it('should list the nodes with their status, firmware and linked devices', () => {
    const i18n = Cypress.env('i18n');
    cy.visit('/dashboard/integration/device/matter/settings');
    cy.wait('@getNodes').then(({ request }) => {
      expect(request.url).to.not.contain('with_clusters');
    });
    cy.get('[data-cy=matter-node-row]').should('have.length', 2);
    cy.contains('[data-cy=matter-node-row]', 'Living room plug')
      .should('contain', 'Gladys Labs · Power strip')
      .and('contain', 'Firmware 2.4.1')
      .find('[data-cy=matter-node-status]')
      .should('contain', i18n.integration.matter.node.status.connected);
    // a node without a name is named after its id, and is offline
    cy.contains('[data-cy=matter-node-row]', i18n.integration.matter.node.unnamed.replace('{{nodeId}}', '2'))
      .find('[data-cy=matter-node-status]')
      .should('contain', i18n.integration.matter.node.status.offline);
    // the cluster tree is in expert mode only
    cy.get('[data-cy=matter-expert-tree]').should('not.exist');
  });

  it('should open the sheet of a node, identify it and share it', () => {
    const i18n = Cypress.env('i18n');
    cy.intercept(
      { method: 'POST', url: api('/node/1/identify') },
      { body: { success: true, identified_endpoints: 2 } }
    ).as('identify');
    cy.intercept(
      { method: 'POST', url: api('/node/1/share') },
      {
        body: {
          success: true,
          manual_pairing_code: '34970112332',
          qr_pairing_code: 'MT:Y.K90AFN00KA0648G00',
          expires_at: new Date(Date.now() + 900000).toISOString(),
          duration_seconds: 900
        }
      }
    ).as('share');
    cy.visit('/dashboard/integration/device/matter/settings');
    cy.contains('[data-cy=matter-node-row]', 'Living room plug').click();
    cy.wait('@getDetails');
    cy.get('[data-cy=matter-node-sheet]').should('be.visible');
    cy.get('[data-cy=matter-node-firmware]').should('contain', '2.4.1');
    cy.get('[data-cy=matter-node-network]')
      .should('contain', i18n.integration.matter.node.network.types.wifi)
      .and('contain', i18n.integration.matter.node.signal.excellent)
      .and('contain', '-58 dBm')
      .and('contain', '192.168.1.20');
    cy.get('[data-cy=matter-node-controller]').should('have.length', 2);
    cy.contains('[data-cy=matter-node-controller]', 'Gladys Assistant').should(
      'contain',
      i18n.integration.matter.node.controllers.thisController
    );
    cy.contains('[data-cy=matter-node-controller]', 'Apple').should('exist');

    cy.get('[data-cy=matter-node-identify]').click();
    cy.wait('@identify');
    cy.get('[data-cy=matter-node-identify-success]').should('be.visible');

    cy.get('[data-cy=matter-node-share]').click();
    cy.wait('@share');
    cy.get('[data-cy=matter-share-sheet]').should('be.visible');
    cy.get('[data-cy=matter-share-code]').should('contain', '3497-011-2332');
    cy.get('[data-cy=matter-share-qr]').should('have.attr', 'src');
    cy.get('[data-cy=matter-share-close]').click();
    cy.get('[data-cy=matter-share-sheet]').should('not.exist');
  });

  it('should follow the status of a node live in its sheet', () => {
    const i18n = Cypress.env('i18n');
    cy.visit('/dashboard/integration/device/matter/settings');
    cy.contains('[data-cy=matter-node-row]', 'Living room plug').click();
    cy.wait('@getDetails');
    cy.get('[data-cy=matter-node-network]').should('contain', '-58 dBm');
    cy.waitForWebSocket();
    cy.sendWebSocket({
      type: 'matter.node-status-changed',
      payload: { node_id: '1', status: 'disconnected', available: false, unreachable_device_paths: [] }
    });
    cy.get('[data-cy=matter-node-unavailable]').should('be.visible');
    // the signal read while it was connected goes away, the rest of the network stays
    cy.get('[data-cy=matter-node-network]')
      .should('contain', '192.168.1.20')
      .and('not.contain', '-58 dBm')
      .and('not.contain', i18n.integration.matter.node.network.signal);
    // its devices follow
    cy.get('[data-cy=matter-node-gladys-device]').each(row =>
      cy.wrap(row).should('contain', i18n.integration.matter.device.unavailable)
    );
    cy.get('[data-cy=matter-node-sheet] [data-cy=matter-node-status]').should(
      'contain',
      i18n.integration.matter.node.status.offline
    );
  });

  describe('when its node comes back', () => {
    const offlineNode = { ...plugNode, is_connected: false, status: 'disconnected', available: false };
    // read while the node is offline: no signal, no controllers
    const offlineDetails = {
      ...plugDetails,
      status: 'disconnected',
      available: false,
      live: false,
      network: { ...plugDetails.network, rssi: null, signal_quality: null },
      controllers: null
    };

    // the answers to the successive reads of the sheet, the last one repeats
    const answerDetails = replies => {
      let reads = 0;
      cy.intercept({ method: 'GET', url: api('/node/1') }, req => {
        req.reply(replies[Math.min(reads, replies.length - 1)]);
        reads += 1;
      }).as('getNodeDetails');
    };
    const sendAvailability = available =>
      cy.sendWebSocket({
        type: 'matter.node-status-changed',
        payload: {
          node_id: '1',
          status: available ? 'connected' : 'disconnected',
          available,
          unreachable_device_paths: []
        }
      });
    const openSheet = node => {
      cy.intercept({ method: 'GET', url: api('/node?*') }, { body: [node] });
      cy.visit('/dashboard/integration/device/matter/settings');
      cy.waitForWebSocket();
      cy.contains('[data-cy=matter-node-row]', 'Living room plug').click();
      cy.get('[data-cy=matter-node-sheet]').should('be.visible');
    };

    it('should read the sheet again', () => {
      answerDetails([{ body: offlineDetails }, { body: plugDetails }]);
      openSheet(offlineNode);
      cy.get('[data-cy=matter-node-unavailable]').should('be.visible');
      cy.get('[data-cy=matter-node-network]').should('not.contain', 'dBm');
      sendAvailability(true);
      cy.get('[data-cy=matter-node-network]').should('contain', '-58 dBm');
      cy.get('[data-cy=matter-node-controller]').should('have.length', 2);
      cy.get('[data-cy=matter-node-unavailable]').should('not.exist');
      cy.get('[data-cy=matter-node-cached]').should('not.exist');
    });

    it('should not keep an answer prepared while the node was offline', () => {
      // the first read is still in flight when the node comes back
      answerDetails([{ body: offlineDetails, delay: 1500 }, { body: plugDetails }]);
      openSheet(offlineNode);
      sendAvailability(true);
      cy.get('[data-cy=matter-node-network]').should('contain', '-58 dBm');
      cy.get('[data-cy=matter-node-cached]').should('not.exist');
      cy.get('@getNodeDetails.all').should('have.length', 2);
    });

    it('should mark the values as the last known until they are read again', () => {
      answerDetails([
        { body: plugDetails },
        { statusCode: 500, body: { status: 500, message: 'Timeout' }, delay: 1500 },
        { body: plugDetails }
      ]);
      openSheet(plugNode);
      cy.get('[data-cy=matter-node-network]').should('contain', '-58 dBm');
      cy.get('[data-cy=matter-node-cached]').should('not.exist');
      cy.wait('@getNodeDetails');
      sendAvailability(false);
      cy.get('[data-cy=matter-node-unavailable]').should('be.visible');
      // the read is slow: the signal read before the outage does not come back meanwhile
      sendAvailability(true);
      cy.get('[data-cy=matter-node-unavailable]').should('not.exist');
      cy.get('[data-cy=matter-node-cached]').should('be.visible');
      cy.get('[data-cy=matter-node-network]').should('not.contain', 'dBm');
      // nor once it failed
      cy.wait('@getNodeDetails');
      cy.get('[data-cy=matter-node-cached]').should('be.visible');
      cy.get('[data-cy=matter-node-network]').should('not.contain', 'dBm');
      // the next read succeeds
      sendAvailability(false);
      cy.get('[data-cy=matter-node-unavailable]').should('be.visible');
      sendAvailability(true);
      cy.get('[data-cy=matter-node-network]').should('contain', '-58 dBm');
      cy.get('[data-cy=matter-node-cached]').should('not.exist');
    });

    it('should not read a closed sheet again', () => {
      answerDetails([{ body: offlineDetails, delay: 3000 }, { body: plugDetails }]);
      openSheet(offlineNode);
      sendAvailability(true);
      cy.get('[data-cy=matter-node-sheet] [data-cy=sheet-close]').click();
      cy.get('[data-cy=matter-node-sheet]').should('not.exist');
      cy.wait('@getNodeDetails');
      // long enough for a second read to be sent
      // eslint-disable-next-line cypress/no-unnecessary-waiting
      cy.wait(500);
      cy.get('@getNodeDetails.all').should('have.length', 1);
    });
  });

  it('should remove a node from its sheet, with its Gladys devices when asked', () => {
    cy.intercept({ method: 'POST', url: api('/node/1/decommission') }, req => {
      req.reply({
        body: { success: true, forced: false, deleted_devices: plugNode.gladys_devices, failed_devices: [] }
      });
    }).as('decommission');
    cy.visit('/dashboard/integration/device/matter/settings');
    cy.contains('[data-cy=matter-node-row]', 'Living room plug').click();
    cy.wait('@getDetails');
    cy.get('[data-cy=matter-node-remove]').click();
    cy.get('[data-cy=matter-node-remove-confirm]')
      .should('contain', 'Living room plug – Outlet 1')
      .and('contain', 'Living room plug – Outlet 2');
    cy.get('[data-cy=matter-node-remove-devices]').check({ force: true });
    cy.get('[data-cy=confirm-sheet-confirm]').click();
    cy.wait('@decommission').then(({ request }) => {
      expect(request.body.gladys_device_selectors).to.deep.equal(['outlet-1', 'outlet-2']);
    });
    cy.get('[data-cy=matter-node-sheet]').should('not.exist');
    cy.get('.alert-success').should('contain', 'Living room plug');
  });

  it('should show the endpoints and clusters in expert mode', () => {
    cy.visit('/dashboard/integration/device/matter/settings');
    cy.wait('@getNodes');
    cy.get('[data-cy=matter-expert-mode]').click();
    cy.wait('@getNodes').then(({ request }) => {
      expect(request.url).to.contain('with_clusters=true');
    });
    cy.get('[data-cy=matter-expert-tree]')
      .should('be.visible')
      .and('contain', 'MA-onoffpluginunit');
    // the mode is remembered by the browser
    cy.reload();
    cy.get('[data-cy=matter-expert-tree]').should('be.visible');
  });
});

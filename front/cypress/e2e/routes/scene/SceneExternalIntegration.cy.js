// Scene triggers and actions declared by an external integration: the
// declarations are stubbed (they would need an installed Docker container),
// everything else is the real app — the scene is created, edited and saved
// through the actual server.
const SELECTOR = 'ext-frigate';
const TRIGGER_VALUE = `external-integration.scene-event|${SELECTOR}|object_detected`;
const ACTION_VALUE = `external-integration.scene-action|${SELECTOR}|create_snapshot`;
const CAMERA_EXTERNAL_ID = `ext:${SELECTOR}:front`;

const SCENE_INTEGRATIONS = {
  integrations: [
    {
      selector: SELECTOR,
      name: 'Frigate',
      status: 'RUNNING',
      scene_triggers: [
        {
          key: 'object_detected',
          label: { en: 'Object detected', fr: 'Objet détecté' },
          description: { en: 'Frigate detected an object on a camera.' },
          fields: [
            { key: 'camera', type: 'select', source: 'devices', label: { en: 'Camera' }, required: true },
            { key: 'zone', type: 'string', label: { en: 'Zone' } },
            {
              key: 'objects',
              type: 'multi_select',
              label: { en: 'Objects' },
              options: [
                { value: 'person', label: { en: 'A person' } },
                { value: 'car', label: { en: 'A car' } }
              ],
              default: ['person', 'car']
            }
          ],
          variables: [{ key: 'label', type: 'string', label: { en: 'Object type' } }]
        }
      ],
      scene_actions: [
        {
          key: 'create_snapshot',
          label: { en: 'Take a snapshot' },
          fields: [
            { key: 'camera', type: 'select', source: 'devices', label: { en: 'Camera' }, required: true },
            { key: 'house', type: 'select', source: 'houses', label: { en: 'House' } },
            { key: 'caption', type: 'string', label: { en: 'Caption' } },
            { key: 'flash', type: 'boolean', label: { en: 'Flash' }, default: true }
          ],
          outputs: [{ key: 'clip_id', type: 'string', label: { en: 'Clip identifier' } }]
        }
      ]
    }
  ]
};

const DEVICES = [
  { name: 'Front camera', selector: `${SELECTOR}-front`, external_id: CAMERA_EXTERNAL_ID, features: [] }
];

// the scene as persisted by the server, read back with the session token (the
// selector is the last segment of the editor URL: the creation page suffixes it)
const getSavedScene = () =>
  cy.window().then(win => {
    const { access_token: accessToken } = JSON.parse(win.localStorage.getItem('user'));
    const selector = Cypress.env('integrationSceneUrl')
      .split('/')
      .pop();
    return cy
      .request({
        method: 'GET',
        url: `${Cypress.env('serverUrl')}/api/v1/scene/${selector}`,
        headers: { authorization: `Bearer ${accessToken}` }
      })
      .its('body');
  });

describe('Scene - external integration triggers and actions', () => {
  beforeEach(() => {
    cy.login();
  });

  it('Should create the scene', () => {
    cy.visit('/dashboard/scene');
    cy.contains('scene.newButton')
      .should('have.class', 'btn-outline-primary')
      .click();

    cy.get('input')
      .first()
      .as('sceneInput');
    cy.get('@sceneInput').clear();
    cy.get('@sceneInput').type('Integration scene');

    cy.get('.fe-activity').click();

    cy.contains('newScene.createSceneButton')
      .should('have.class', 'btn-primary')
      .click();

    cy.url().should('include', `${Cypress.config().baseUrl}/dashboard/scene/integration-scene`);

    cy.url().then(url => {
      Cypress.env('integrationSceneUrl', url.replace(Cypress.config().baseUrl, ''));
    });
  });

  it('Should add a declared trigger and a declared action, then save the declared shapes', () => {
    // the house created by the account setup
    const house = Cypress.env('house');
    cy.intercept('GET', '**/api/v1/external_integration/scene', SCENE_INTEGRATIONS).as('getSceneIntegrations');
    cy.intercept('GET', `**/api/v1/service/${SELECTOR}/device`, DEVICES).as('getDevices');

    const sceneUrl = Cypress.env('integrationSceneUrl');
    expect(sceneUrl).to.exist;
    cy.visit(sceneUrl);
    cy.wait('@getSceneIntegrations');

    // the "Integrations" category of the trigger picker
    cy.contains('editScene.addNewTriggerButton')
      .should('have.class', 'btn-outline-primary')
      .click();
    cy.contains('editScene.triggerCategories.integrations').should('exist');
    cy.get(`[data-cy="type-picker-option"][data-value="${TRIGGER_VALUE}"]`)
      .should('contain', 'Object detected')
      .should('contain', 'Frigate')
      .click();
    cy.wait('@getDevices');

    // the required device filter blocks the save while empty (a wildcard on
    // a required filter would fire on every camera), then the information the
    // trigger passes on, named by label (never by path)
    cy.contains('button', 'editScene.saveButton').click();
    const requiredFieldError = Cypress.env('i18n')
      .editScene.externalIntegration.requiredFieldError.replace('{{field}}', 'Camera')
      .replace('{{title}}', 'Frigate · Object detected');
    cy.get('.alert-danger').should('contain', requiredFieldError);
    cy.get('select#config_camera').select(CAMERA_EXTERNAL_ID);
    cy.contains('editScene.externalIntegration.variablesAvailable').should('exist');
    cy.contains('.badge', 'Object type').should('exist');
    cy.contains('{{triggerEvent.data.label}}').should('not.exist');

    // the "Integrations" category of the action picker
    cy.contains('editScene.addStepButton')
      .should('have.class', 'btn-outline-primary')
      .click();
    cy.contains('editScene.actionCategories.integrations').should('exist');
    cy.get(`[data-cy="type-picker-option"][data-value="${ACTION_VALUE}"]`)
      .should('contain', 'Take a snapshot')
      .click();
    cy.wait('@getDevices');

    // the device parameter, the house parameter (the real houses of Gladys,
    // stored by selector), the variables-aware string parameter and the
    // results of the action, named by label
    cy.get('select#config_camera')
      .last()
      .select(CAMERA_EXTERNAL_ID);
    cy.get(`select#config_house option[value="${house.selector}"]`).should('contain', house.name);
    cy.get('select#config_house').select(house.selector);
    // typing '{{' alone opens the list of the information available, as the
    // help text of the field says (no third character needed), and picking
    // an entry inserts it by label
    cy.get('.tagify__input').type('{{}{{}');
    cy.get('.tagify__dropdown')
      .should('be.visible')
      .contains('.tagify__dropdown__item', 'Object type')
      .click();
    cy.get('.tagify__input .tagify__tag').should('contain', 'Object type');
    cy.get('.tagify__input').type(' detected');
    cy.contains('editScene.externalIntegration.outputsAvailable').should('exist');
    cy.contains('.badge', 'Clip identifier').should('exist');

    cy.contains('button', 'editScene.saveButton').click();
    cy.contains('editScene.savedLabel').should('exist');

    // the persisted JSON carries the generic types with the declared shapes
    getSavedScene().then(scene => {
      const trigger = scene.triggers.find(candidate => candidate.type === 'external-integration.scene-event');
      expect(trigger).to.include({ integration: SELECTOR, trigger_key: 'object_detected' });
      expect(trigger.fields).to.include({ camera: CAMERA_EXTERNAL_ID });
      expect(trigger.fields.objects).to.deep.equal(['person', 'car']);
      const action = scene.actions.flat().find(candidate => candidate.type === 'external-integration.scene-action');
      expect(action).to.include({ integration: SELECTOR, action_key: 'create_snapshot' });
      expect(action.fields).to.include({
        camera: CAMERA_EXTERNAL_ID,
        house: house.selector,
        caption: '{{triggerEvent.data.label}} detected'
      });
    });
  });

  // the collapsed desktop cards and the rows of the phone are built by two callers
  ['macbook-15', 'iphone-x'].forEach(viewport => {
    it(`Should name the devices, houses and options in the summaries (${viewport})`, () => {
      const house = Cypress.env('house');
      cy.viewport(viewport);
      cy.intercept('GET', '**/api/v1/external_integration/scene', SCENE_INTEGRATIONS).as('getSceneIntegrations');
      cy.intercept('GET', '**/api/v1/device', DEVICES).as('getAllDevices');
      cy.intercept('GET', `**/api/v1/service/${SELECTOR}/device`, DEVICES);

      const sceneUrl = Cypress.env('integrationSceneUrl');
      expect(sceneUrl).to.exist;
      cy.visit(sceneUrl);
      cy.wait(['@getSceneIntegrations', '@getAllDevices']);

      cy.contains('Objects: A person, A car · Camera: Front camera').should('be.visible');
      cy.contains(`Flash: Yes · Camera: Front camera · House: ${house.name}`).should('be.visible');
      cy.contains(CAMERA_EXTERNAL_ID).should('not.exist');
    });
  });

  it('Should keep the identifier of a deleted device in the summaries', () => {
    cy.intercept('GET', '**/api/v1/external_integration/scene', SCENE_INTEGRATIONS).as('getSceneIntegrations');
    cy.intercept('GET', '**/api/v1/device', []).as('getAllDevices');
    cy.intercept('GET', `**/api/v1/service/${SELECTOR}/device`, []);

    const sceneUrl = Cypress.env('integrationSceneUrl');
    expect(sceneUrl).to.exist;
    cy.visit(sceneUrl);
    cy.wait(['@getSceneIntegrations', '@getAllDevices']);

    // the summary of the trigger, then the one of the action
    cy.contains(`Objects: A person, A car · Camera: ${CAMERA_EXTERNAL_ID}`).should('be.visible');
    cy.contains(`Flash: Yes · Camera: ${CAMERA_EXTERNAL_ID}`).should('be.visible');
  });

  it('Should name the variables only in the text of a declared action in the summaries', () => {
    const sceneUrl = Cypress.env('integrationSceneUrl');
    expect(sceneUrl).to.exist;
    cy.intercept('GET', '**/api/v1/external_integration/scene', SCENE_INTEGRATIONS).as('getSceneIntegrations');
    cy.intercept('GET', `**/api/v1/service/${SELECTOR}/device`, DEVICES);
    const trigger = {
      type: 'external-integration.scene-event',
      integration: SELECTOR,
      trigger_key: 'object_detected',
      fields: { zone: '{{triggerEvent.data.label}}' }
    };
    const action = {
      type: 'external-integration.scene-action',
      integration: SELECTOR,
      action_key: 'create_snapshot',
      fields: { caption: '{{triggerEvent.data.label}} seen' }
    };
    const selector = sceneUrl.split('/').pop();
    cy.intercept('GET', `**/api/v1/scene/${selector}`, {
      name: 'Integration scene',
      icon: 'activity',
      active: true,
      selector,
      triggers: [trigger],
      actions: [[action, { ...action, action_key: 'removed_action' }]],
      tags: []
    }).as('getScene');
    cy.visit(sceneUrl);
    cy.wait(['@getScene', '@getSceneIntegrations']);

    // the matcher compares the filter literally: naming the variable would show another filter
    cy.contains('Zone: {{triggerEvent.data.label}}').should('be.visible');
    cy.contains('Caption: [Object type] seen').should('be.visible');
    // without a declaration, the stored text
    cy.contains('caption: {{triggerEvent.data.label}} seen').should('be.visible');
  });

  it('Should refuse the save while the declarations cannot be loaded', () => {
    cy.intercept('GET', '**/api/v1/external_integration/scene', { statusCode: 500, body: {} }).as(
      'getSceneIntegrations'
    );

    const sceneUrl = Cypress.env('integrationSceneUrl');
    expect(sceneUrl).to.exist;
    cy.visit(sceneUrl);
    cy.wait('@getSceneIntegrations');

    // without a declaration, the summary shows the stored keys and values
    cy.contains(`flash: true · camera: ${CAMERA_EXTERNAL_ID}`).should('be.visible');

    // the cards wait for the catalog instead of posing as orphans
    cy.contains('editScene.triggers.external-integration.scene-event').click();
    cy.contains('editScene.externalIntegration.catalogLoading').should('exist');
    cy.contains('editScene.externalIntegration.triggerNotInstalled').should('not.exist');

    // the save retries the catalog once, then refuses: an unchecked required
    // filter must never be persisted
    cy.contains('button', 'editScene.saveButton').click();
    cy.wait('@getSceneIntegrations');
    cy.get('.alert-danger').should(
      'contain',
      Cypress.env('i18n').editScene.externalIntegration.catalogUnavailableError
    );
  });

  it('Should save on the retried catalog when the first request failed', () => {
    let requests = 0;
    cy.intercept('GET', '**/api/v1/external_integration/scene', req => {
      requests += 1;
      // the editor opens on a failed request, the save retries and gets the list
      req.reply(requests === 1 ? { statusCode: 500, body: {} } : SCENE_INTEGRATIONS);
    }).as('getSceneIntegrations');
    cy.intercept('GET', `**/api/v1/service/${SELECTOR}/device`, DEVICES).as('getDevices');

    const sceneUrl = Cypress.env('integrationSceneUrl');
    expect(sceneUrl).to.exist;
    cy.visit(sceneUrl);
    cy.wait('@getSceneIntegrations');
    cy.contains('editScene.externalIntegration.catalogLoading').should('exist');

    // the retried list is what the save validates against (not a stale
    // state): the filled required filter passes, the cards come alive
    cy.contains('button', 'editScene.saveButton').click();
    cy.wait('@getSceneIntegrations');
    cy.get('.alert-danger').should('not.exist');
    cy.contains('Frigate · Object detected').should('exist');
  });

  it('Should keep the cards, flagged as orphans, when the integration is gone', () => {
    cy.intercept('GET', '**/api/v1/external_integration/scene', { integrations: [] }).as('getSceneIntegrations');

    const sceneUrl = Cypress.env('integrationSceneUrl');
    expect(sceneUrl).to.exist;
    cy.visit(sceneUrl);
    cy.wait('@getSceneIntegrations');

    // the collapsed cards carry the generic labels: expand them to read the warnings
    cy.contains('editScene.triggers.external-integration.scene-event').click();
    cy.contains('editScene.externalIntegration.triggerNotInstalled').should('exist');
    cy.contains('editScene.actions.external-integration.scene-action').click();
    cy.contains('editScene.externalIntegration.actionNotInstalled').should('exist');

    // the scene still saves as-is: the orphan cards are kept untouched
    cy.contains('button', 'editScene.saveButton').click();
    cy.contains('editScene.savedLabel').should('exist');
    getSavedScene().then(scene => {
      expect(scene.triggers.some(candidate => candidate.type === 'external-integration.scene-event')).to.equal(true);
      expect(scene.actions.flat().some(candidate => candidate.type === 'external-integration.scene-action')).to.equal(
        true
      );
    });
  });

  it('Should delete the scene', () => {
    const sceneUrl = Cypress.env('integrationSceneUrl');
    expect(sceneUrl).to.exist;
    cy.visit(sceneUrl);

    cy.contains('editScene.deleteButton').click();
    // Confirmation button
    cy.contains('editScene.deleteButton').click();

    cy.url().should('eq', `${Cypress.config().baseUrl}/dashboard/scene`);
  });
});

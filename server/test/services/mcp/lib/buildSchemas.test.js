const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { stub, fake } = sinon;
const nock = require('nock');
const dns = require('dns');
const {
  SYSTEM_VARIABLE_NAMES,
  COVER_STATE,
  AI_CHAT_TOOL_CATEGORIES,
  AI_GENERATED_SCENE_TAG,
} = require('../../../../utils/constants');
const { ServiceNotConfiguredError } = require('../../../../utils/coreErrors');
const {
  getAllResources,
  getAllTools,
  extractProvidedActionTypes,
  flattenUnionIssues,
} = require('../../../../services/mcp/lib/buildSchemas');
const {
  isSensorFeature,
  isSwitchableFeature,
  isLightControlFeature,
  isShutterFeature,
  isHistoryFeature,
  isBatteryFeature,
  isWritableSensorFeature,
} = require('../../../../services/mcp/lib/selectFeature');
const { findBySimilarity } = require('../../../../services/mcp/lib/findBySimilarity');
const { SCENE_CREATE_TOOL_DESCRIPTION } = require('../../../../services/mcp/lib/sceneSchemas');
const { mcpToolsToChatApiFormat } = require('../../../../services/mcp/lib/mcpToolsToChatApiFormat');

describe('build schemas', () => {
  it('should build home structure resources schema', async () => {
    const rooms = [
      {
        id: 'room-1',
        name: 'Salon',
        selector: 'salon',
      },
      {
        id: 'room-2',
        name: 'Chambre',
        selector: 'chambre',
      },
      {
        id: 'room-3',
        name: 'Cuisine',
        selector: 'cuisine',
      },
    ];

    const devices = [
      {
        selector: 'device-sensor-1',
        name: 'Temperature Sensor',
        room: { selector: 'salon' },
        features: [
          {
            id: 1,
            selector: 'device-sensor-1-temp',
            name: 'Temperature',
            category: 'temperature-sensor',
            type: 'decimal',
          },
          {
            id: 2,
            selector: 'device-sensor-1-humidity',
            name: 'Humidity',
            category: 'humidity-sensor',
            type: 'decimal',
          },
        ],
      },
      {
        selector: 'device-light-1',
        name: 'Living Room Light',
        room: { selector: 'salon' },
        features: [
          {
            id: 3,
            selector: 'device-light-1-binary',
            name: 'On/Off',
            category: 'light',
            type: 'binary',
          },
        ],
      },
      {
        selector: 'device-dimmer-1',
        name: 'Dimmer Light',
        room: { selector: 'salon' },
        features: [
          {
            id: 7,
            selector: 'device-dimmer-1-brightness',
            name: 'Brightness',
            category: 'light',
            type: 'integer',
          },
        ],
      },
      {
        selector: 'device-combined-1',
        name: 'Smart Plug',
        room: { selector: 'chambre' },
        features: [
          {
            id: 8,
            selector: 'device-combined-1-energy',
            name: 'Energy Consumption',
            category: 'energy-sensor',
            type: 'decimal',
          },
          {
            id: 9,
            selector: 'device-combined-1-power',
            name: 'Power',
            category: 'switch',
            type: 'binary',
          },
        ],
      },
    ];

    const mcpHandler = {
      serviceId: '7056e3d4-31cc-4d2a-bbdd-128cd49755e6',
      getAllResources,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      gladys: {
        room: {
          getAll: stub().resolves(rooms),
        },
        device: {
          get: stub().resolves(devices),
        },
      },
    };

    const resources = await mcpHandler.getAllResources();

    expect(resources[0].name).to.eq('home');
    expect(resources[0].uri).to.eq('schema://home');

    const result = await resources[0].cb({ href: 'schema://home' });
    const homeSchema = JSON.parse(result.contents[0].text);

    // Verify all rooms are present
    expect(homeSchema).to.have.property('salon');
    expect(homeSchema).to.have.property('chambre');
    expect(homeSchema).to.have.property('cuisine');

    // Verify sensor device in salon
    expect(homeSchema.salon.devices['device-sensor-1']).to.deep.equal({
      name: 'Temperature Sensor',
      selector: 'device-sensor-1',
      features: [
        {
          name: 'Temperature',
          selector: 'device-sensor-1-temp',
          category: 'temperature-sensor',
          type: 'decimal',
          access: ['read'],
        },
        {
          name: 'Humidity',
          selector: 'device-sensor-1-humidity',
          category: 'humidity-sensor',
          type: 'decimal',
          access: ['read'],
        },
      ],
    });

    // Verify switchable device (light) in salon
    expect(homeSchema.salon.devices['device-light-1']).to.deep.equal({
      name: 'Living Room Light',
      selector: 'device-light-1',
      features: [
        {
          name: 'On/Off',
          selector: 'device-light-1-binary',
          category: 'light',
          type: 'binary',
          access: ['write', 'read'],
        },
      ],
    });

    // Verify combined device (sensor + switchable) with merged features in chambre
    expect(homeSchema.chambre.devices['device-combined-1']).to.deep.equal({
      name: 'Smart Plug',
      selector: 'device-combined-1',
      features: [
        {
          name: 'Energy Consumption',
          selector: 'device-combined-1-energy',
          category: 'energy-sensor',
          type: 'decimal',
          access: ['read'],
        },
        {
          name: 'Power',
          selector: 'device-combined-1-power',
          category: 'switch',
          type: 'binary',
          access: ['write', 'read'],
        },
      ],
    });

    expect(homeSchema.salon.devices).to.not.have.property('device-dimmer-1');

    expect(mcpHandler.gladys.room.getAll.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.get.callCount).to.eq(1);
  });

  it('should include text virtual sensors in home structure resources schema', async () => {
    const rooms = [{ id: 'room-1', name: 'Salon', selector: 'salon' }];
    const devices = [
      {
        selector: 'device-sensor-text',
        name: 'Mixed Sensor',
        service: { name: 'mqtt' },
        room: { selector: 'salon' },
        features: [
          {
            id: 1,
            selector: 'device-sensor-text-temp',
            name: 'Temperature',
            category: 'temperature-sensor',
            type: 'decimal',
            read_only: true,
          },
          {
            id: 2,
            selector: 'device-sensor-text-plate',
            name: 'Plate',
            category: 'text',
            type: 'text',
            read_only: true,
          },
        ],
      },
      {
        selector: 'device-text-only',
        name: 'License Plate Sensor',
        service: { name: 'mqtt' },
        room: { selector: 'salon' },
        features: [
          {
            id: 3,
            selector: 'device-text-only-value',
            name: 'Plate',
            category: 'text',
            type: 'text',
            read_only: true,
          },
        ],
      },
    ];

    const mcpHandler = {
      serviceId: '7056e3d4-31cc-4d2a-bbdd-128cd49755e6',
      getAllResources,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      gladys: {
        room: { getAll: stub().resolves(rooms) },
        device: { get: stub().resolves(devices) },
      },
    };

    const resources = await mcpHandler.getAllResources();
    const result = await resources[0].cb({ href: 'schema://home' });
    const homeSchema = JSON.parse(result.contents[0].text);

    expect(homeSchema.salon.devices['device-sensor-text']).to.deep.equal({
      name: 'Mixed Sensor',
      selector: 'device-sensor-text',
      features: [
        {
          name: 'Temperature',
          selector: 'device-sensor-text-temp',
          category: 'temperature-sensor',
          type: 'decimal',
          access: ['write', 'read'],
        },
        {
          name: 'Plate',
          selector: 'device-sensor-text-plate',
          category: 'text',
          type: 'text',
          access: ['write', 'read'],
        },
      ],
    });

    expect(homeSchema.salon.devices['device-text-only']).to.deep.equal({
      name: 'License Plate Sensor',
      selector: 'device-text-only',
      features: [
        {
          name: 'Plate',
          selector: 'device-text-only-value',
          category: 'text',
          type: 'text',
          access: ['write', 'read'],
        },
      ],
    });
  });

  it('should handle devices without room assignment in getAllResources', async () => {
    const rooms = [
      {
        id: 'room-1',
        name: 'Salon',
        selector: 'salon',
      },
    ];

    const devices = [
      {
        selector: 'device-sensor-1',
        name: 'Temperature Sensor',
        room: { selector: 'salon' },
        features: [
          {
            id: 1,
            selector: 'device-sensor-1-temp',
            name: 'Temperature',
            category: 'temperature-sensor',
            type: 'decimal',
          },
        ],
      },
      {
        selector: 'device-no-room',
        name: 'Device Without Room',
        room: null, // Device without room assignment
        features: [
          {
            id: 2,
            selector: 'device-no-room-temp',
            name: 'Temperature',
            category: 'temperature-sensor',
            type: 'decimal',
          },
        ],
      },
      {
        selector: 'device-light-no-room',
        name: 'Light Without Room',
        room: null, // Device without room assignment
        features: [
          {
            id: 3,
            selector: 'device-light-no-room-binary',
            name: 'On/Off',
            category: 'light',
            type: 'binary',
          },
        ],
      },
    ];

    const mcpHandler = {
      serviceId: '7056e3d4-31cc-4d2a-bbdd-128cd49755e6',
      getAllResources,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      gladys: {
        room: {
          getAll: stub().resolves(rooms),
        },
        device: {
          get: stub().resolves(devices),
        },
      },
    };

    // Should not throw error
    const resources = await mcpHandler.getAllResources();

    expect(resources[0].name).to.eq('home');
    const result = await resources[0].cb({ href: 'schema://home' });
    const homeSchema = JSON.parse(result.contents[0].text);

    // Verify only devices with rooms are included
    expect(homeSchema.salon.devices).to.have.property('device-sensor-1');
    expect(homeSchema['no-room'].devices).to.have.property('device-no-room');
    expect(homeSchema['no-room'].devices).to.have.property('device-light-no-room');
  });

  it('should return schema with all available tools', async () => {
    const rooms = [
      {
        id: 'room-1',
        name: 'Salon',
        selector: 'salon',
      },
      {
        id: 'room-2',
        name: 'Chambre',
        selector: 'chambre',
      },
    ];
    const scenes = [
      {
        id: 'scene-1',
        name: 'Scene morning',
        selector: 'scene-morning',
      },
      {
        id: 'scene-2',
        name: 'Scene night',
        selector: 'scene-night',
      },
    ];
    const houses = [
      {
        id: 'house-1',
        name: 'Main house',
        selector: 'main-house',
      },
    ];

    const devices = [
      {
        selector: 'device-temp-1',
        name: 'Temperature Sensor',
        room: { selector: 'salon', name: 'Living Room' },
        features: [
          {
            id: 1,
            selector: 'device-temp-1-temp',
            name: 'Temperature',
            category: 'temperature-sensor',
            type: 'decimal',
            last_value: 22.5,
            unit: '°C',
            keep_history: true,
          },
        ],
      },
      {
        selector: 'device-light-1',
        name: 'Living Room Light',
        room: { selector: 'salon', name: 'Living Room' },
        features: [
          {
            id: 2,
            selector: 'device-light-1-binary',
            name: 'On/Off',
            category: 'light',
            type: 'binary',
            last_value: 1,
          },
        ],
      },
      {
        selector: 'device-switch-1',
        name: 'Room switch',
        room: { selector: 'chambre', name: 'Room' },
        features: [
          {
            id: 3,
            selector: 'device-switch-1-binary',
            name: 'On/Off',
            category: 'switch',
            type: 'binary',
            last_value: 0,
          },
        ],
      },
    ];

    const mcpHandler = {
      serviceId: '7056e3d4-31cc-4d2a-bbdd-128cd49755e6',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().callsFake((feature) => ({
        value: feature.last_value,
        unit: feature.unit,
      })),
      findBySimilarity,
      gladys: {
        room: {
          getAll: stub().resolves(rooms),
        },
        user: {
          get: stub().resolves([
            { id: 'user-1', name: 'John', selector: 'john' },
            { id: 'user-2', name: 'Pepper', selector: 'pepper' },
          ]),
        },
        house: {
          get: stub().resolves(houses),
        },
        calendar: {
          get: stub().resolves([{ id: 'calendar-1', name: 'Family', selector: 'family-calendar' }]),
        },
        area: {
          get: stub().resolves([{ id: 'area-1', name: 'Home', selector: 'home-area' }]),
        },
        scene: {
          get: stub().resolves(scenes),
          create: stub().resolves({
            id: 'scene-created-id',
            name: 'MCP Generated Scene',
            selector: 'mcp-generated-scene',
          }),
        },
        device: {
          get: stub().resolves(devices),
          getBySelector: stub().callsFake((selector) => {
            return Promise.resolve(devices.find((d) => d.selector === selector));
          }),
          setValue: stub().resolves(),
          getDeviceFeaturesAggregates: stub().resolves({
            device: { name: 'Capteur température' },
            deviceFeature: { name: 'Température' },
            values: [
              {
                created_at: '2025-10-30T19:52:46.361Z',
                value: 18.58,
                max_value: 18.58,
                min_value: 18.58,
                sum_value: 18.58,
                count_value: 1,
              },
              {
                created_at: '2025-10-30T20:02:39.008Z',
                value: 18.63,
                max_value: 18.63,
                min_value: 18.63,
                sum_value: 18.63,
                count_value: 1,
              },
              {
                created_at: '2025-10-30T20:02:39.013Z',
                value: 18.65,
                max_value: 18.65,
                min_value: 18.65,
                sum_value: 18.65,
                count_value: 1,
              },
            ],
          }),
          camera: {
            getLiveImagesInRoom: stub().resolves(['data:image/jpeg;base64,/9j/4AAQ', 'data:image/jpeg;base64,ABCD']),
          },
        },
        event: {
          emit: fake(),
        },
      },
      levenshtein: {
        distance: stub().returns(4),
      },
      toon: stub().returns('toonmockdata'),
    };

    const tools = await mcpHandler.getAllTools();

    // AI chat router categories: exact mapping for every exposed tool.
    const categoriesByIntent = Object.fromEntries(tools.map((tool) => [tool.intent, tool.config.categories]));
    expect(categoriesByIntent).to.deep.equal({
      'camera.get-image': [AI_CHAT_TOOL_CATEGORIES.DEVICE_QUERY, AI_CHAT_TOOL_CATEGORIES.OTHER],
      'scene.create': [AI_CHAT_TOOL_CATEGORIES.SCENES],
      'scene.start': [
        AI_CHAT_TOOL_CATEGORIES.SCENES,
        AI_CHAT_TOOL_CATEGORIES.DEVICE_CONTROL,
        AI_CHAT_TOOL_CATEGORIES.OTHER,
      ],
      'device.get-state': [
        AI_CHAT_TOOL_CATEGORIES.SCENES,
        AI_CHAT_TOOL_CATEGORIES.DEVICE_CONTROL,
        AI_CHAT_TOOL_CATEGORIES.DEVICE_QUERY,
        AI_CHAT_TOOL_CATEGORIES.OTHER,
      ],
      'device.turn-on-off': [AI_CHAT_TOOL_CATEGORIES.DEVICE_CONTROL, AI_CHAT_TOOL_CATEGORIES.OTHER],
      'device.get-history': [AI_CHAT_TOOL_CATEGORIES.DEVICE_QUERY, AI_CHAT_TOOL_CATEGORIES.OTHER],
      'web.fetch': [AI_CHAT_TOOL_CATEGORIES.WEB_AND_TIME, AI_CHAT_TOOL_CATEGORIES.OTHER],
      'time.compare-times': [
        AI_CHAT_TOOL_CATEGORIES.WEB_AND_TIME,
        AI_CHAT_TOOL_CATEGORIES.SCENES,
        AI_CHAT_TOOL_CATEGORIES.OTHER,
      ],
    });

    // Tool: camera.get-image
    expect(tools[0].intent).to.eq('camera.get-image');
    expect(tools[0].config.title).to.eq('Get image from camera');
    expect(tools[0].config.description).to.eq('Get image from camera in specific room.');

    const cameraResult = await tools[0].cb({ room: 'salon' });
    expect(mcpHandler.gladys.device.camera.getLiveImagesInRoom.calledWith('room-1')).to.eq(true);
    expect(cameraResult.content).to.be.an('array');
    expect(cameraResult.content.length).to.eq(2);
    expect(cameraResult.content[0]).to.deep.equal({
      type: 'image',
      data: '/9j/4AAQ',
      mimeType: 'image/jpeg',
    });
    expect(cameraResult.content[1]).to.deep.equal({
      type: 'image',
      data: 'ABCD',
      mimeType: 'image/jpeg',
    });

    // Tool: scene.create
    expect(tools[1].intent).to.eq('scene.create');
    expect(tools[1].config.title).to.eq('Create scene');
    expect(tools[1].config.description).to.eq(SCENE_CREATE_TOOL_DESCRIPTION);
    const sceneCreatedResult = await tools[1].cb({
      name: 'MCP Generated Scene',
      icon: 'bell',
      triggers: [{ type: 'system.start' }],
      actions: [[{ type: 'light.turn-on', devices: ['device-light-1'] }]],
      tags: [{ name: 'ai-generated' }],
    });
    expect(mcpHandler.gladys.scene.create.callCount).to.eq(1);
    expect(sceneCreatedResult.content[0].text).to.eq('toonmockdata');

    let flatActionsError = null;
    try {
      await tools[1].cb({
        name: 'MCP Generated Scene 2',
        icon: 'bell',
        triggers: [{ type: 'system.start' }],
        actions: [{ type: 'light.turn-on', devices: ['device-light-1'] }],
        tags: [{ name: 'ai-generated' }],
      });
    } catch (e) {
      flatActionsError = e;
    }
    expect(flatActionsError).to.be.an('error');
    expect(flatActionsError.message).to.contain('scene.create validation failed (422)');
    expect(mcpHandler.gladys.scene.create.callCount).to.eq(1);

    let triggerInActionsError = null;
    try {
      await tools[1].cb({
        name: 'Scene with trigger in actions',
        icon: 'bell',
        triggers: [{ type: 'system.start' }],
        actions: [
          [
            {
              type: 'device.new-state',
              device_feature: 'mqtt-lumiere',
              operator: '=',
              value: 1,
              threshold_only: true,
            },
          ],
          [{ type: 'delay', unit: 'minutes', value: 45 }],
        ],
      });
    } catch (e) {
      triggerInActionsError = e;
    }
    expect(triggerInActionsError).to.be.an('error');
    expect(triggerInActionsError.message).to.contain('must be in the top-level triggers array');
    expect(mcpHandler.gladys.scene.create.callCount).to.eq(1);

    const sceneCreatedWithUserAction = await tools[1].cb({
      name: 'Notify user scene',
      icon: 'bell',
      triggers: [{ type: 'system.start' }],
      actions: [[{ type: 'message.send', user: 'john', text: 'Hello John' }]],
      tags: [],
    });
    expect(sceneCreatedWithUserAction.content[0].text).to.eq('toonmockdata');

    const sceneCreatedWithDeviceFeatureSelector = await tools[1].cb({
      name: 'Get device value scene',
      icon: 'bell',
      triggers: [{ type: 'system.start' }],
      actions: [[{ type: 'device.get-value', device_feature: 'device-temp-1-temp' }]],
      tags: [],
    });
    expect(sceneCreatedWithDeviceFeatureSelector.content[0].text).to.eq('toonmockdata');

    let invalidDeviceFeatureSelectorError = null;
    try {
      await tools[1].cb({
        name: 'Get invalid device value scene',
        icon: 'bell',
        triggers: [{ type: 'system.start' }],
        actions: [[{ type: 'device.get-value', device_feature: 'unknown-feature' }]],
        tags: [],
      });
    } catch (e) {
      invalidDeviceFeatureSelectorError = e;
    }
    expect(invalidDeviceFeatureSelectorError).to.be.an('error');
    expect(invalidDeviceFeatureSelectorError.message).to.contain('scene.create validation failed (422)');

    const sunriseSceneResult = await tools[1].cb({
      name: 'Sunrise scene',
      icon: 'bell',
      triggers: [{ type: 'time.sunrise', house: 'main-house' }],
      actions: [[{ type: 'light.turn-on', devices: ['device-light-1'] }]],
      tags: [],
    });
    expect(sunriseSceneResult.content[0].text).to.eq('toonmockdata');

    let invalidUserError = null;
    try {
      await tools[1].cb({
        name: 'Notify invalid user scene',
        icon: 'bell',
        triggers: [{ type: 'system.start' }],
        actions: [[{ type: 'message.send', user: 'unknown-user', text: 'Hello' }]],
        tags: [],
      });
    } catch (e) {
      invalidUserError = e;
    }
    expect(invalidUserError).to.be.an('error');
    expect(invalidUserError.message).to.contain('scene.create validation failed (422)');

    let sceneCreateError = null;
    try {
      await tools[1].cb({
        icon: 'bell',
        triggers: [{ type: 'system.start' }],
        actions: [],
      });
    } catch (e) {
      sceneCreateError = e;
    }
    expect(sceneCreateError).to.be.an('error');
    expect(sceneCreateError.message).to.contain('scene.create validation failed (422)');

    let missingTimeTriggerError = null;
    try {
      await tools[1].cb({
        name: 'Scene with invalid time trigger',
        icon: 'bell',
        triggers: [
          {
            type: 'time.changed',
            scheduler_type: 'every-day',
          },
        ],
        actions: [[{ type: 'light.turn-on', devices: ['device-light-1'] }]],
      });
    } catch (e) {
      missingTimeTriggerError = e;
    }
    expect(missingTimeTriggerError).to.be.an('error');
    expect(missingTimeTriggerError.message).to.contain('scene.create validation failed (422)');
    expect(missingTimeTriggerError.message).to.contain('triggers');

    let missingSunriseHouseError = null;
    try {
      await tools[1].cb({
        name: 'Sunrise without house',
        icon: 'bell',
        triggers: [{ type: 'time.sunrise' }],
        actions: [[{ type: 'light.turn-on', devices: ['device-light-1'] }]],
      });
    } catch (e) {
      missingSunriseHouseError = e;
    }
    expect(missingSunriseHouseError).to.be.an('error');
    expect(missingSunriseHouseError.message).to.contain('scene.create validation failed (422)');

    // Tool: scene.start
    expect(tools[2].intent).to.eq('scene.start');
    expect(tools[2].config.title).to.eq('Start scene');
    expect(tools[2].config.description).to.eq('Start a home automation scene.');

    const sceneResult = await tools[2].cb({ scene: 'Scene morning' });
    expect(mcpHandler.gladys.event.emit.callCount).to.eq(1);
    expect(mcpHandler.gladys.event.emit.firstCall.args[0]).to.eq('intent.scene.start');
    expect(sceneResult.content).to.deep.equal([{ type: 'text', text: 'scene.start command sent' }]);

    // A scene deleted after the schemas were built must not be reported as
    // started: the callback looks the scene up live.
    mcpHandler.gladys.scene.get = stub().resolves([]);
    let unknownSceneError = null;
    try {
      await tools[2].cb({ scene: 'Scene morning' });
    } catch (e) {
      unknownSceneError = e;
    }
    expect(unknownSceneError).to.be.an('error');
    expect(unknownSceneError.message).to.eq('Scene "Scene morning" not found');
    expect(mcpHandler.gladys.event.emit.callCount).to.eq(1);

    // Same when a similarly named scene remains: the deleted scene must not
    // start the other one through a fuzzy match.
    mcpHandler.gladys.scene.get = stub().resolves([
      { id: 'scene-3', name: 'Scene mornings', selector: 'scene-mornings' },
    ]);
    unknownSceneError = null;
    try {
      await tools[2].cb({ scene: 'Scene morning' });
    } catch (e) {
      unknownSceneError = e;
    }
    expect(unknownSceneError).to.be.an('error');
    expect(unknownSceneError.message).to.eq('Scene "Scene morning" not found');
    expect(mcpHandler.gladys.event.emit.callCount).to.eq(1);

    // Tool: device.get-state
    expect(tools[3].intent).to.eq('device.get-state');
    expect(tools[3].config.title).to.eq('Get states from devices');
    expect(tools[3].config.description).to.eq('Get last state of specific device type or in a specific room.');

    const stateResultAll = await tools[3].cb({ room: undefined, device_type: undefined });
    expect(stateResultAll.content.length).to.eq(1);

    const stateResultRoom = await tools[3].cb({ room: 'salon', device_type: undefined });
    expect(stateResultRoom.content.length).to.eq(1);

    const stateResultType = await tools[3].cb({ room: undefined, device_type: 'light' });
    expect(stateResultType.content.length).to.eq(1);

    // Tool: device.turn-on-off by device
    expect(tools[4].intent).to.eq('device.turn-on-off');
    expect(tools[4].config.title).to.eq('Turn on/off devices');
    expect(tools[4].config.requireDeviceTargeting).to.eq(true);

    const turnOnOffApiTool = mcpToolsToChatApiFormat(tools).find((tool) => tool.function.name === 'device_turn_on_off');
    expect(turnOnOffApiTool.function.parameters.anyOf).to.deep.equal([
      { required: ['action', 'device'] },
      { required: ['action', 'room', 'device_category'] },
    ]);

    const missingTargetResult = await tools[4].cb({ action: 'off' });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(0);
    expect(missingTargetResult.content[0].text).to.eq(
      'device.turn-off: missing target. Provide device name, or both room and device_category. Never call with only action.',
    );

    const turnOnResult = await tools[4].cb({ action: 'on', device: 'Living Room Light' });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq(1);
    expect(turnOnResult.content[0].text).to.eq('device.turn-on command sent for Living Room Light');

    mcpHandler.gladys.device.setValue.resetHistory();

    // Tool: device.turn-on-off by device with similarity
    mcpHandler.levenshtein.distance.returns(2);
    const turnOnResultSimilar = await tools[4].cb({ action: 'on', device: 'A Living Room Light' });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq(1);
    expect(turnOnResultSimilar.content[0].text).to.eq('device.turn-on command sent for Living Room Light');

    mcpHandler.gladys.device.setValue.resetHistory();

    // Test device.turn-on-off by room and category
    mcpHandler.levenshtein.distance.returns(4);
    const turnOffResult = await tools[4].cb({
      action: 'off',
      room: 'chambre',
      device_category: 'switch',
    });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq(0);
    expect(turnOffResult.content[0].text).to.eq(
      'device.turn-off command sent for devices in room chambre with category switch',
    );

    mcpHandler.gladys.device.setValue.resetHistory();

    const noDeviceResult = await tools[4].cb({
      action: 'on',
      device: 'non-existent-device',
    });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(0);
    expect(noDeviceResult.content[0].text).to.eq(
      'device.turn-on command not sent, no device found matching "non-existent-device"',
    );

    const mixedTargetingResult = await tools[4].cb({
      action: 'off',
      device: 'Room switch',
      room: 'salon',
      device_category: 'light',
    });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(0);
    expect(mixedTargetingResult.content[0].text).to.eq(
      'device.turn-off: mixed targeting. Provide device name only, or both room and device_category without device.',
    );

    // Test device.get-history
    const getHistoryResult = await tools[5].cb({
      room: 'salon',
      device: 'temperature sensor',
      feature: 'temperature-sensor:decimal',
      period: 'last-month',
    });
    expect(mcpHandler.gladys.device.getDeviceFeaturesAggregates.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.getDeviceFeaturesAggregates.firstCall.args[0]).to.eq('device-temp-1-temp');
    expect(mcpHandler.gladys.device.getDeviceFeaturesAggregates.firstCall.args[1]).to.eq(43200);
    expect(mcpHandler.gladys.device.getDeviceFeaturesAggregates.firstCall.args[2]).to.eq(500);
    expect(getHistoryResult.content[0].text).to.eq('toonmockdata');

    mcpHandler.gladys.device.getDeviceFeaturesAggregates.resetHistory();

    const getHistoryDefaultFeatureResult = await tools[5].cb({
      room: 'salon',
      device: 'temperature sensor',
      period: 'last-month',
    });
    expect(mcpHandler.gladys.device.getDeviceFeaturesAggregates.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.getDeviceFeaturesAggregates.firstCall.args[0]).to.eq('device-temp-1-temp');
    expect(mcpHandler.gladys.device.getDeviceFeaturesAggregates.firstCall.args[1]).to.eq(43200);
    expect(mcpHandler.gladys.device.getDeviceFeaturesAggregates.firstCall.args[2]).to.eq(500);
    expect(getHistoryDefaultFeatureResult.content[0].text).to.eq('toonmockdata');

    mcpHandler.gladys.device.getDeviceFeaturesAggregates.resetHistory();

    const historyDisabledResult = await tools[5].cb({
      room: 'salon',
      feature: 'humidity-sensor:decimal',
      period: 'last-month',
    });
    expect(mcpHandler.gladys.device.getDeviceFeaturesAggregates.callCount).to.eq(0);
    expect(historyDisabledResult.content[0].text).to.eq('device.get-history, no device or feature found');

    expect(mcpHandler.gladys.room.getAll.callCount).to.eq(1);
    expect(mcpHandler.gladys.scene.get.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.get.callCount).to.eq(1);
  });

  it('should handle devices without room assignment in getAllTools', async () => {
    const rooms = [
      {
        id: 'room-1',
        name: 'Salon',
        selector: 'salon',
      },
    ];
    const scenes = [
      {
        id: 'scene-1',
        name: 'Scene morning',
        selector: 'scene-morning',
      },
    ];

    const devices = [
      {
        selector: 'device-temp-1',
        name: 'Temperature Sensor',
        room: { selector: 'salon', name: 'Living Room' },
        features: [
          {
            id: 1,
            selector: 'device-temp-1-temp',
            name: 'Temperature',
            category: 'temperature-sensor',
            type: 'decimal',
            last_value: 22.5,
            unit: '°C',
          },
        ],
      },
      {
        selector: 'device-no-room',
        name: 'Sensor Without Room',
        room: null, // Device without room assignment
        features: [
          {
            id: 2,
            selector: 'device-no-room-temp',
            name: 'Temperature',
            category: 'temperature-sensor',
            type: 'decimal',
            last_value: 20.0,
            unit: '°C',
          },
        ],
      },
      {
        selector: 'device-light-no-room',
        name: 'Light Without Room',
        room: null, // Device without room assignment
        features: [
          {
            id: 3,
            selector: 'device-light-no-room-binary',
            name: 'On/Off',
            category: 'light',
            type: 'binary',
            last_value: 1,
          },
        ],
      },
    ];

    const mcpHandler = {
      serviceId: '7056e3d4-31cc-4d2a-bbdd-128cd49755e6',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().callsFake((feature) => ({
        value: feature.last_value,
        unit: feature.unit,
      })),
      findBySimilarity,
      gladys: {
        room: {
          getAll: stub().resolves(rooms),
        },
        user: {
          get: stub().resolves([{ id: 'user-1', name: 'John', selector: 'john' }]),
        },
        house: {
          get: stub().resolves([{ id: 'house-1', name: 'Main house', selector: 'main-house' }]),
        },
        calendar: {
          get: stub().resolves([{ id: 'calendar-1', name: 'Family', selector: 'family-calendar' }]),
        },
        area: {
          get: stub().resolves([{ id: 'area-1', name: 'Home', selector: 'home-area' }]),
        },
        scene: {
          get: stub().resolves(scenes),
          create: stub().resolves({
            id: 'scene-created-id',
            name: 'MCP Generated Scene',
            selector: 'mcp-generated-scene',
          }),
        },
        device: {
          get: stub().resolves(devices),
          getBySelector: stub().callsFake((selector) => {
            return Promise.resolve(devices.find((d) => d.selector === selector));
          }),
          setValue: stub().resolves(),
          camera: {
            getLiveImagesInRoom: stub().resolves(['data:image/jpeg;base64,/9j/4AAQ']),
          },
        },
        event: {
          emit: fake(),
        },
      },
      levenshtein: {
        distance: stub().returns(4),
      },
      toon: stub().returns(),
    };

    // Should not throw error
    const tools = await mcpHandler.getAllTools();

    // Verify tools are created successfully
    expect(tools).to.be.an('array');
    expect(tools.length).to.eq(8);

    // Test device.get-state - should return all devices with and without room
    const stateResult = await tools[3].cb({ room: undefined, device_type: undefined });
    expect(stateResult.content.length).to.eq(1);

    // Test device.turn-on-off - for device without room
    const turnOnResult = await tools[4].cb({ action: 'on', device: 'Light Without Room' });
    expect(mcpHandler.gladys.device.setValue.args[0][0].room).to.eq(null);
    expect(turnOnResult.content[0].text).to.eq('device.turn-on command sent for Light Without Room');
  });

  it('should expose device.get-energy-consumption for energy monitoring devices', async () => {
    const rooms = [{ id: 'room-1', name: 'Salon', selector: 'salon' }];

    const devices = [
      {
        selector: 'prise-onduleur',
        name: 'Prise onduleur',
        room: { selector: 'salon', name: 'Salon' },
        features: [
          {
            id: 'feature-consumption',
            selector: 'prise-onduleur-thirty-minutes-consumption',
            name: 'Consommation',
            category: 'energy-sensor',
            type: 'thirty-minutes-consumption',
            unit: 'watt-hour',
            keep_history: true,
          },
          {
            id: 'feature-cost',
            selector: 'prise-onduleur-thirty-minutes-consumption-cost',
            name: 'Coût',
            category: 'energy-sensor',
            type: 'thirty-minutes-consumption-cost',
            unit: 'euro',
            energy_parent_id: 'feature-consumption',
            keep_history: true,
          },
        ],
      },
      {
        selector: 'prise-tele',
        name: 'Prise télé',
        room: { selector: 'salon', name: 'Salon' },
        features: [
          {
            id: 'feature-tele-consumption',
            selector: 'prise-tele-thirty-minutes-consumption',
            name: 'Consommation',
            category: 'energy-sensor',
            type: 'thirty-minutes-consumption',
            unit: 'watt-hour',
            keep_history: true,
          },
        ],
      },
    ];

    const getConsumptionByDates = stub().resolves([
      {
        device: { name: 'Prise onduleur' },
        deviceFeature: {
          name: 'Consommation',
          selector: 'prise-onduleur-thirty-minutes-consumption',
          currency_unit: null,
        },
        values: [
          { created_at: new Date('2026-07-11T22:00:00.000Z'), value: 0.05, sum_value: 2.345678, count_value: 48 },
        ],
      },
    ]);

    const mcpHandler = {
      serviceId: '7056e3d4-31cc-4d2a-bbdd-128cd49755e6',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().callsFake((feature) => ({
        value: feature.last_value,
        unit: feature.unit,
      })),
      findBySimilarity,
      gladys: {
        room: {
          getAll: stub().resolves(rooms),
        },
        user: {
          get: stub().resolves([{ id: 'user-1', name: 'John', selector: 'john' }]),
        },
        house: {
          get: stub().resolves([{ id: 'house-1', name: 'Main house', selector: 'main-house' }]),
        },
        variable: {
          getValue: stub().callsFake((name) =>
            Promise.resolve(name === SYSTEM_VARIABLE_NAMES.TIMEZONE ? 'Europe/Paris' : null),
          ),
        },
        calendar: {
          get: stub().resolves([]),
        },
        area: {
          get: stub().resolves([]),
        },
        scene: {
          get: stub().resolves([]),
          create: stub(),
        },
        device: {
          get: stub().resolves(devices),
          getBySelector: stub().callsFake((selector) => {
            return Promise.resolve(devices.find((d) => d.selector === selector));
          }),
          setValue: stub().resolves(),
          energySensorManager: {
            getConsumptionByDates,
          },
          camera: {
            getLiveImagesInRoom: stub().resolves([]),
          },
        },
        event: {
          emit: fake(),
        },
      },
      levenshtein: {
        distance: stub().returns(4),
      },
      toon: stub().returns('toonmockdata'),
    };

    const tools = await mcpHandler.getAllTools();
    const energyTool = tools.find((tool) => tool.intent === 'device.get-energy-consumption');

    expect(energyTool).to.not.eq(undefined);
    expect(energyTool.config.categories).to.deep.equal([
      AI_CHAT_TOOL_CATEGORIES.DEVICE_QUERY,
      AI_CHAT_TOOL_CATEGORIES.OTHER,
    ]);

    // Consumption in kWh for a single day: uses the consumption feature.
    const kwhResult = await energyTool.cb({
      device: 'Prise onduleur',
      start_date: '2026-07-12',
      end_date: '2026-07-12',
      unit: 'kwh',
    });
    expect(getConsumptionByDates.callCount).to.eq(1);
    expect(getConsumptionByDates.firstCall.args[0]).to.deep.equal(['prise-onduleur-thirty-minutes-consumption']);
    expect(getConsumptionByDates.firstCall.args[1]).to.deep.equal({
      from: new Date(2026, 6, 12),
      to: new Date(2026, 6, 13),
      group_by: 'day',
      display_mode: 'kwh',
    });
    expect(kwhResult.content[0].text).to.eq('toonmockdata');
    expect(mcpHandler.toon.lastCall.args[0]).to.deep.equal({
      device: 'Prise onduleur',
      feature: 'Consommation',
      unit: 'kWh',
      start_date: '2026-07-12',
      end_date: '2026-07-12',
      group_by: 'day',
      timezone: 'Europe/Paris',
      total: 2.346,
      values: [{ date: '2026-07-12', value: 2.346 }],
    });

    // Cost in currency for a full month: uses the cost feature and includes the
    // home subscription as a separate entry.
    getConsumptionByDates.resetHistory();
    getConsumptionByDates.resolves([
      {
        device: { name: 'Prise onduleur' },
        deviceFeature: {
          name: 'Abonnement',
          currency_unit: 'euro',
          is_subscription: true,
        },
        values: [
          { created_at: new Date('2026-05-31T22:00:00.000Z'), value: 0.42, sum_value: 0.42 },
          { created_at: new Date('2026-06-01T22:00:00.000Z'), value: 0.42, sum_value: 0.42 },
        ],
      },
      {
        device: { name: 'Prise onduleur' },
        deviceFeature: {
          name: 'Coût',
          selector: 'prise-onduleur-thirty-minutes-consumption-cost',
          currency_unit: 'euro',
        },
        values: [
          { created_at: new Date('2026-05-31T22:00:00.000Z'), value: 0.1, sum_value: 1.234567 },
          { created_at: new Date('2026-06-01T22:00:00.000Z'), value: 0.1, sum_value: 2.1 },
        ],
      },
    ]);

    const currencyResult = await energyTool.cb({
      device: 'Prise onduleur',
      start_date: '2026-06-01',
      end_date: '2026-06-30',
      unit: 'currency',
    });
    expect(getConsumptionByDates.callCount).to.eq(1);
    expect(getConsumptionByDates.firstCall.args[0]).to.deep.equal(['prise-onduleur-thirty-minutes-consumption-cost']);
    expect(getConsumptionByDates.firstCall.args[1]).to.deep.equal({
      from: new Date(2026, 5, 1),
      to: new Date(2026, 6, 1),
      group_by: 'day',
      display_mode: 'currency',
    });
    expect(currencyResult.content[0].text).to.eq('toonmockdata');
    expect(mcpHandler.toon.lastCall.args[0]).to.deep.equal({
      device: 'Prise onduleur',
      feature: 'Coût',
      unit: 'euro',
      start_date: '2026-06-01',
      end_date: '2026-06-30',
      group_by: 'day',
      timezone: 'Europe/Paris',
      total: 3.33,
      values: [
        { date: '2026-06-01', value: 1.23 },
        { date: '2026-06-02', value: 2.1 },
      ],
      home_subscription: {
        name: 'Abonnement',
        total: 0.84,
      },
    });

    // Cost on a device without cost tracking configured.
    getConsumptionByDates.resetHistory();
    const noCostResult = await energyTool.cb({
      device: 'Prise télé',
      start_date: '2026-06-01',
      end_date: '2026-06-30',
      unit: 'currency',
    });
    expect(getConsumptionByDates.callCount).to.eq(0);
    expect(noCostResult.content[0].text).to.contain('no consumption cost tracking configured on Prise télé');

    // Empty period: adds an explicit note.
    getConsumptionByDates.resolves([
      {
        device: { name: 'Prise télé' },
        deviceFeature: {
          name: 'Consommation',
          selector: 'prise-tele-thirty-minutes-consumption',
          currency_unit: null,
        },
        values: [],
      },
    ]);
    const emptyResult = await energyTool.cb({
      device: 'Prise télé',
      start_date: '2026-07-12',
      end_date: '2026-07-12',
      unit: 'kwh',
    });
    expect(emptyResult.content[0].text).to.eq('toonmockdata');
    expect(mcpHandler.toon.lastCall.args[0].total).to.eq(0);
    expect(mcpHandler.toon.lastCall.args[0].note).to.eq(
      'No consumption data recorded for this device over this period.',
    );

    // Unknown device.
    const unknownDeviceResult = await energyTool.cb({
      device: 'Unknown device',
      start_date: '2026-07-12',
      end_date: '2026-07-12',
      unit: 'kwh',
    });
    expect(unknownDeviceResult.content[0].text).to.eq(
      'device.get-energy-consumption: no energy monitoring device found matching "Unknown device"',
    );

    // Invalid dates.
    const invalidDateResult = await energyTool.cb({
      device: 'Prise onduleur',
      start_date: '12/07/2026',
      end_date: '2026-07-12',
      unit: 'kwh',
    });
    expect(invalidDateResult.content[0].text).to.eq(
      'device.get-energy-consumption: start_date and end_date must be in YYYY-MM-DD format, ' +
        'with a month between 01 and 12 and a day between 01 and 31',
    );

    // Out-of-range month and day are still rejected.
    const invalidMonthResult = await energyTool.cb({
      device: 'Prise onduleur',
      start_date: '2026-13-01',
      end_date: '2026-13-31',
      unit: 'kwh',
    });
    expect(invalidMonthResult.content[0].text).to.contain('must be in YYYY-MM-DD format');
    const invalidDayResult = await energyTool.cb({
      device: 'Prise onduleur',
      start_date: '2026-07-00',
      end_date: '2026-07-32',
      unit: 'kwh',
    });
    expect(invalidDayResult.content[0].text).to.contain('must be in YYYY-MM-DD format');

    // February 29th on a non-leap year: the model means "end of February", the day
    // is clamped to the last day of the month instead of failing the whole call.
    getConsumptionByDates.resetHistory();
    getConsumptionByDates.resolves([
      {
        device: { name: 'Prise onduleur' },
        deviceFeature: {
          name: 'Consommation',
          selector: 'prise-onduleur-thirty-minutes-consumption',
          currency_unit: null,
        },
        values: [{ created_at: new Date('2026-01-31T23:00:00.000Z'), value: 12, sum_value: 12 }],
      },
    ]);
    const clampedFebruaryResult = await energyTool.cb({
      device: 'Prise onduleur',
      start_date: '2026-02-01',
      end_date: '2026-02-29',
      unit: 'kwh',
      group_by: 'month',
    });
    expect(getConsumptionByDates.callCount).to.eq(1);
    expect(getConsumptionByDates.firstCall.args[1]).to.deep.equal({
      from: new Date(2026, 1, 1),
      to: new Date(2026, 2, 1),
      group_by: 'month',
      display_mode: 'kwh',
    });
    expect(clampedFebruaryResult.content[0].text).to.eq('toonmockdata');
    // The effective period is echoed back, not the out-of-range input.
    expect(mcpHandler.toon.lastCall.args[0].start_date).to.eq('2026-02-01');
    expect(mcpHandler.toon.lastCall.args[0].end_date).to.eq('2026-02-28');
    expect(mcpHandler.toon.lastCall.args[0].values).to.deep.equal([{ date: '2026-02', value: 12 }]);

    // A whole year grouped by month: the buckets are local midnight, and serializing
    // them as UTC instants labelled every month one month early east of Greenwich.
    getConsumptionByDates.resetHistory();
    getConsumptionByDates.resolves([
      {
        device: { name: 'Prise onduleur' },
        deviceFeature: {
          name: 'Consommation',
          selector: 'prise-onduleur-thirty-minutes-consumption',
          currency_unit: null,
        },
        values: [
          { created_at: new Date('2025-12-31T23:00:00.000Z'), value: 1, sum_value: 118.247 },
          { created_at: new Date('2026-01-31T23:00:00.000Z'), value: 1, sum_value: 121.17 },
          { created_at: new Date('2026-02-28T23:00:00.000Z'), value: 1, sum_value: 126.954 },
        ],
      },
    ]);
    await energyTool.cb({
      device: 'Prise onduleur',
      start_date: '2026-01-01',
      end_date: '2026-12-31',
      unit: 'kwh',
      group_by: 'month',
    });
    expect(mcpHandler.toon.lastCall.args[0].values).to.deep.equal([
      { date: '2026-01', value: 118.247 },
      { date: '2026-02', value: 121.17 },
      { date: '2026-03', value: 126.954 },
    ]);

    // Hour and year grouping report their own granularity.
    getConsumptionByDates.resetHistory();
    getConsumptionByDates.resolves([
      {
        device: { name: 'Prise onduleur' },
        deviceFeature: {
          name: 'Consommation',
          selector: 'prise-onduleur-thirty-minutes-consumption',
          currency_unit: null,
        },
        values: [{ created_at: new Date('2026-07-12T06:00:00.000Z'), value: 1, sum_value: 0.5 }],
      },
    ]);
    await energyTool.cb({
      device: 'Prise onduleur',
      start_date: '2026-07-12',
      end_date: '2026-07-12',
      unit: 'kwh',
      group_by: 'hour',
    });
    expect(mcpHandler.toon.lastCall.args[0].values).to.deep.equal([{ date: '2026-07-12 08:00+02:00', value: 0.5 }]);

    // Night a timezone falls back: both buckets are 02:00 on the Paris clock, so the
    // offset is what keeps them from collapsing into one duplicated date.
    getConsumptionByDates.resetHistory();
    getConsumptionByDates.resolves([
      {
        device: { name: 'Prise onduleur' },
        deviceFeature: {
          name: 'Consommation',
          selector: 'prise-onduleur-thirty-minutes-consumption',
          currency_unit: null,
        },
        values: [
          { created_at: new Date('2025-10-26T00:00:00.000Z'), value: 1, sum_value: 0.3 },
          { created_at: new Date('2025-10-26T01:00:00.000Z'), value: 1, sum_value: 0.4 },
        ],
      },
    ]);
    await energyTool.cb({
      device: 'Prise onduleur',
      start_date: '2025-10-26',
      end_date: '2025-10-26',
      unit: 'kwh',
      group_by: 'hour',
    });
    expect(mcpHandler.toon.lastCall.args[0].values).to.deep.equal([
      { date: '2025-10-26 02:00+02:00', value: 0.3 },
      { date: '2025-10-26 02:00+01:00', value: 0.4 },
    ]);

    // Same night west of Greenwich, where the offset is negative: 01:00 happens twice
    // in New York too, on 2025-11-02.
    getConsumptionByDates.resetHistory();
    mcpHandler.gladys.variable.getValue.resolves('America/New_York');
    getConsumptionByDates.resolves([
      {
        device: { name: 'Prise onduleur' },
        deviceFeature: {
          name: 'Consommation',
          selector: 'prise-onduleur-thirty-minutes-consumption',
          currency_unit: null,
        },
        values: [
          { created_at: new Date('2025-11-02T05:00:00.000Z'), value: 1, sum_value: 0.5 },
          { created_at: new Date('2025-11-02T06:00:00.000Z'), value: 1, sum_value: 0.6 },
        ],
      },
    ]);
    await energyTool.cb({
      device: 'Prise onduleur',
      start_date: '2025-11-02',
      end_date: '2025-11-02',
      unit: 'kwh',
      group_by: 'hour',
    });
    expect(mcpHandler.toon.lastCall.args[0].values).to.deep.equal([
      { date: '2025-11-02 01:00-04:00', value: 0.5 },
      { date: '2025-11-02 01:00-05:00', value: 0.6 },
    ]);

    // A home sitting at UTC: the offset is zero, and still reported as +00:00 so the
    // hourly format never changes shape. Not read off Intl's timeZoneName, which
    // spells that case "GMT" on ICU 76 and "GMT+00:00" on ICU 78.
    mcpHandler.gladys.variable.getValue.resolves('UTC');
    getConsumptionByDates.resolves([
      {
        device: { name: 'Prise onduleur' },
        deviceFeature: {
          name: 'Consommation',
          selector: 'prise-onduleur-thirty-minutes-consumption',
          currency_unit: null,
        },
        values: [{ created_at: new Date('2026-01-01T00:00:00.000Z'), value: 1, sum_value: 0.7 }],
      },
    ]);
    await energyTool.cb({
      device: 'Prise onduleur',
      start_date: '2026-01-01',
      end_date: '2026-01-01',
      unit: 'kwh',
      group_by: 'hour',
    });
    expect(mcpHandler.toon.lastCall.args[0].timezone).to.eq('UTC');
    expect(mcpHandler.toon.lastCall.args[0].values).to.deep.equal([{ date: '2026-01-01 00:00+00:00', value: 0.7 }]);
    mcpHandler.gladys.variable.getValue.callsFake((name) =>
      Promise.resolve(name === SYSTEM_VARIABLE_NAMES.TIMEZONE ? 'Europe/Paris' : null),
    );

    getConsumptionByDates.resolves([
      {
        device: { name: 'Prise onduleur' },
        deviceFeature: {
          name: 'Consommation',
          selector: 'prise-onduleur-thirty-minutes-consumption',
          currency_unit: null,
        },
        values: [{ created_at: new Date('2025-12-31T23:00:00.000Z'), value: 1, sum_value: 1500 }],
      },
    ]);
    await energyTool.cb({
      device: 'Prise onduleur',
      start_date: '2026-01-01',
      end_date: '2026-12-31',
      unit: 'kwh',
      group_by: 'year',
    });
    expect(mcpHandler.toon.lastCall.args[0].values).to.deep.equal([{ date: '2026', value: 1500 }]);

    // No TIMEZONE variable set yet: fall back to the same default the other tools use.
    mcpHandler.gladys.variable.getValue.resolves(null);
    await energyTool.cb({
      device: 'Prise onduleur',
      start_date: '2026-01-01',
      end_date: '2026-12-31',
      unit: 'kwh',
      group_by: 'year',
    });
    expect(mcpHandler.toon.lastCall.args[0].timezone).to.eq('Europe/Paris');
    mcpHandler.gladys.variable.getValue.callsFake((name) =>
      Promise.resolve(name === SYSTEM_VARIABLE_NAMES.TIMEZONE ? 'Europe/Paris' : null),
    );

    // Same clamping on a leap year keeps February 29th, and on a 30-day month.
    getConsumptionByDates.resetHistory();
    await energyTool.cb({
      device: 'Prise onduleur',
      start_date: '2024-02-29',
      end_date: '2024-04-31',
      unit: 'kwh',
    });
    expect(getConsumptionByDates.firstCall.args[1]).to.deep.include({
      from: new Date(2024, 1, 29),
      to: new Date(2024, 4, 1),
    });
    expect(mcpHandler.toon.lastCall.args[0].start_date).to.eq('2024-02-29');
    expect(mcpHandler.toon.lastCall.args[0].end_date).to.eq('2024-04-30');

    // Years below 0100 keep their century: new Date(year, ...) would map them to
    // 1900-1999 and query a period two millennia away from the one asked for.
    getConsumptionByDates.resetHistory();
    await energyTool.cb({
      device: 'Prise onduleur',
      start_date: '0000-02-29',
      end_date: '0000-03-01',
      unit: 'kwh',
    });
    const expectedYearZeroFrom = new Date(2000, 0, 1);
    expectedYearZeroFrom.setFullYear(0, 1, 29);
    const expectedYearZeroTo = new Date(2000, 0, 1);
    expectedYearZeroTo.setFullYear(0, 2, 2);
    expect(getConsumptionByDates.firstCall.args[1]).to.deep.include({
      from: expectedYearZeroFrom,
      to: expectedYearZeroTo,
    });
    expect(getConsumptionByDates.firstCall.args[1].from.getFullYear()).to.eq(0);
    expect(mcpHandler.toon.lastCall.args[0].start_date).to.eq('0000-02-29');

    getConsumptionByDates.resetHistory();
    const reversedDatesResult = await energyTool.cb({
      device: 'Prise onduleur',
      start_date: '2026-07-12',
      end_date: '2026-07-10',
      unit: 'kwh',
    });
    expect(reversedDatesResult.content[0].text).to.eq(
      'device.get-energy-consumption: start_date must be before or equal to end_date',
    );
  });

  it('should not expose device.get-energy-consumption without energy monitoring devices', async () => {
    const mcpHandler = {
      serviceId: '7056e3d4-31cc-4d2a-bbdd-128cd49755e6',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      findBySimilarity,
      gladys: {
        room: {
          getAll: stub().resolves([{ id: 'room-1', name: 'Salon', selector: 'salon' }]),
        },
        user: {
          get: stub().resolves([]),
        },
        house: {
          get: stub().resolves([]),
        },
        calendar: {
          get: stub().resolves([]),
        },
        area: {
          get: stub().resolves([]),
        },
        scene: {
          get: stub().resolves([]),
          create: stub(),
        },
        device: {
          get: stub().resolves([
            {
              selector: 'device-temp-1',
              name: 'Temperature Sensor',
              room: { selector: 'salon', name: 'Salon' },
              features: [
                {
                  id: 1,
                  selector: 'device-temp-1-temp',
                  name: 'Temperature',
                  category: 'temperature-sensor',
                  type: 'decimal',
                },
              ],
            },
          ]),
        },
        event: {
          emit: fake(),
        },
      },
      levenshtein: {
        distance: stub().returns(4),
      },
      toon: stub().returns('toonmockdata'),
    };

    const tools = await mcpHandler.getAllTools();
    expect(tools.find((tool) => tool.intent === 'device.get-energy-consumption')).to.eq(undefined);
  });

  const buildBatteryMcpHandler = (extraDevices = []) => {
    const rooms = [
      { id: 'room-1', name: 'Salon', selector: 'salon', house_id: 'house-1' },
      { id: 'room-2', name: 'Chambre', selector: 'chambre', house_id: 'house-1' },
      { id: 'room-3', name: 'Cuisine', selector: 'cuisine', house_id: 'house-1' },
    ];

    const devices = [
      {
        selector: 'capteur-temperature-salon',
        name: 'Capteur température salon',
        room: { selector: 'salon', name: 'Salon' },
        features: [
          {
            id: 'feature-temperature-salon',
            selector: 'capteur-temperature-salon-temperature',
            name: 'Température',
            category: 'temperature-sensor',
            type: 'decimal',
            last_value: 22.5,
            unit: 'celsius',
          },
          {
            id: 'feature-battery-temperature-salon',
            selector: 'capteur-temperature-salon-battery',
            name: 'Batterie',
            category: 'battery',
            type: 'integer',
            last_value: 87,
            unit: 'percent',
          },
        ],
      },
      {
        selector: 'capteur-porte-chambre',
        name: 'Capteur porte chambre',
        room: { selector: 'chambre', name: 'Chambre' },
        features: [
          {
            id: 'feature-battery-porte-chambre',
            selector: 'capteur-porte-chambre-battery',
            name: 'Batterie',
            category: 'battery',
            type: 'integer',
            last_value: 12,
            unit: 'percent',
          },
        ],
      },
      {
        selector: 'detecteur-fumee',
        name: 'Détecteur de fumée',
        features: [
          {
            id: 'feature-battery-detecteur-fumee',
            selector: 'detecteur-fumee-battery',
            name: 'Batterie',
            category: 'battery',
            type: 'integer',
            last_value: null,
            unit: 'percent',
          },
        ],
      },
      {
        selector: 'telecommande-chambre',
        name: 'Télécommande chambre',
        room: { selector: 'chambre', name: 'Chambre' },
        features: [
          {
            id: 'feature-battery-telecommande',
            selector: 'telecommande-chambre-battery',
            name: 'Batterie',
            category: 'battery',
            type: 'integer',
            last_value: null,
            unit: 'percent',
          },
        ],
      },
      {
        selector: 'capteur-humidite-salon',
        name: 'Capteur humidité salon',
        room: { selector: 'salon', name: 'Salon' },
        features: [
          {
            id: 'feature-battery-humidite-salon',
            selector: 'capteur-humidite-salon-battery',
            name: 'Batterie',
            category: 'battery',
            type: 'integer',
            last_value: 50,
            unit: 'percent',
          },
        ],
      },
      {
        selector: 'lampe-cuisine',
        name: 'Lampe cuisine',
        room: { selector: 'cuisine', name: 'Cuisine' },
        features: [
          {
            id: 'feature-lampe-cuisine',
            selector: 'lampe-cuisine-binary',
            name: 'On/Off',
            category: 'light',
            type: 'binary',
            last_value: 1,
          },
        ],
      },
      ...extraDevices,
    ];

    return {
      serviceId: '7056e3d4-31cc-4d2a-bbdd-128cd49755e6',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().callsFake((feature) => ({
        value: feature.last_value,
        unit: feature.unit,
        age: '5min',
      })),
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves(rooms) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub() },
        variable: { getValue: stub().resolves(null) },
        device: {
          get: stub().resolves(devices),
          getBySelector: stub().callsFake((selector) => Promise.resolve(devices.find((d) => d.selector === selector))),
          setValue: stub().resolves(),
          camera: { getLiveImagesInRoom: stub().resolves([]) },
        },
        event: { emit: fake() },
      },
      // A distance above the similarity threshold: only exact names match.
      levenshtein: { distance: stub().returns(4) },
      toon: stub().returns('toonmockdata'),
    };
  };

  it('should expose device.get-battery-levels sorted from the lowest battery level', async () => {
    const mcpHandler = buildBatteryMcpHandler();

    const tools = await mcpHandler.getAllTools();
    const batteryTool = tools.find((tool) => tool.intent === 'device.get-battery-levels');

    expect(batteryTool).to.not.eq(undefined);
    expect(batteryTool.config.title).to.eq('Get battery levels of devices');
    expect(batteryTool.config.categories).to.deep.equal([
      AI_CHAT_TOOL_CATEGORIES.DEVICE_QUERY,
      AI_CHAT_TOOL_CATEGORIES.OTHER,
    ]);

    const batteryApiTool = mcpToolsToChatApiFormat(tools).find(
      (tool) => tool.function.name === 'device_get_battery_levels',
    );
    expect(batteryApiTool.function.parameters.required).to.eq(undefined);
    expect(batteryApiTool.function.parameters.properties.device.enum).to.deep.equal([
      'Capteur température salon',
      'Capteur porte chambre',
      'Détecteur de fumée',
      'Télécommande chambre',
      'Capteur humidité salon',
    ]);

    // "donne moi l'état en % de toutes les piles": the whole home, lowest battery first,
    // and the devices that never reported a level at the end.
    const allBatteriesResult = await batteryTool.cb({});
    expect(allBatteriesResult.content[0].text).to.eq('toonmockdata');
    // No battery warning threshold configured in this instance: no threshold is
    // exposed, and no level is flagged as below it.
    expect(Object.keys(mcpHandler.toon.firstCall.args[0])).to.deep.equal(['batteries']);
    expect(mcpHandler.toon.firstCall.args[0].batteries).to.deep.equal([
      {
        room: 'Chambre',
        device: 'Capteur porte chambre',
        feature: 'Batterie',
        category: 'battery',
        value: 12,
        unit: 'percent',
        age: '5min',
      },
      {
        room: 'Salon',
        device: 'Capteur humidité salon',
        feature: 'Batterie',
        category: 'battery',
        value: 50,
        unit: 'percent',
        age: '5min',
      },
      {
        room: 'Salon',
        device: 'Capteur température salon',
        feature: 'Batterie',
        category: 'battery',
        value: 87,
        unit: 'percent',
        age: '5min',
      },
      {
        room: 'No room',
        device: 'Détecteur de fumée',
        feature: 'Batterie',
        category: 'battery',
        value: null,
        unit: 'percent',
        age: '5min',
      },
      {
        room: 'Chambre',
        device: 'Télécommande chambre',
        feature: 'Batterie',
        category: 'battery',
        value: null,
        unit: 'percent',
        age: '5min',
      },
    ]);
  });

  it('should filter device.get-battery-levels by device and by room', async () => {
    const mcpHandler = buildBatteryMcpHandler();

    const tools = await mcpHandler.getAllTools();
    const batteryTool = tools.find((tool) => tool.intent === 'device.get-battery-levels');

    // "quel est l'état de la pile du capteur température salon"
    const singleDeviceResult = await batteryTool.cb({ device: 'Capteur température salon' });
    expect(singleDeviceResult.content[0].text).to.eq('toonmockdata');
    expect(mcpHandler.toon.firstCall.args[0].batteries).to.deep.equal([
      {
        room: 'Salon',
        device: 'Capteur température salon',
        feature: 'Batterie',
        category: 'battery',
        value: 87,
        unit: 'percent',
        age: '5min',
      },
    ]);

    mcpHandler.toon.resetHistory();

    const roomResult = await batteryTool.cb({ room: 'Chambre' });
    expect(roomResult.content[0].text).to.eq('toonmockdata');
    expect(mcpHandler.toon.firstCall.args[0].batteries.map(({ device, value }) => ({ device, value }))).to.deep.equal([
      { device: 'Capteur porte chambre', value: 12 },
      { device: 'Télécommande chambre', value: null },
    ]);
  });

  it('should read device.get-battery-levels of a whole house passed as a room', async () => {
    const mcpHandler = buildBatteryMcpHandler();
    // The chat gateway calls the tool with the raw arguments of the model, which is not
    // bound by the room enum: "l'état des piles de la maison" passes the house name.
    mcpHandler.gladys.house.get = stub().resolves([{ id: 'house-1', name: 'Maison', selector: 'maison' }]);

    const tools = await mcpHandler.getAllTools();
    const batteryTool = tools.find((tool) => tool.intent === 'device.get-battery-levels');

    const houseResult = await batteryTool.cb({ room: 'Maison' });
    expect(houseResult.content[0].text).to.eq('toonmockdata');
    // Every battery of the rooms of that house, plus the device without a room.
    expect(mcpHandler.toon.firstCall.args[0].batteries.map(({ device }) => device)).to.deep.equal([
      'Capteur porte chambre',
      'Capteur humidité salon',
      'Capteur température salon',
      'Détecteur de fumée',
      'Télécommande chambre',
    ]);
  });

  it('should read device.get-battery-levels of the whole home when the model passes "No room"', async () => {
    const mcpHandler = buildBatteryMcpHandler();

    const tools = await mcpHandler.getAllTools();
    const batteryTool = tools.find((tool) => tool.intent === 'device.get-battery-levels');

    const batteryApiTool = mcpToolsToChatApiFormat(tools).find(
      (tool) => tool.function.name === 'device_get_battery_levels',
    );
    expect(batteryApiTool.function.parameters.properties.room.enum).to.deep.equal(['Salon', 'Chambre', 'Cuisine']);

    // "État des piles de la maison" with "No room" taken for "no room filter": every
    // battery of the home, and the device of no room still labelled "No room".
    const result = await batteryTool.cb({ room: 'No room' });
    expect(result.content[0].text).to.eq('toonmockdata');
    expect(mcpHandler.toon.firstCall.args[0].batteries.map(({ room, device }) => ({ room, device }))).to.deep.equal([
      { room: 'Chambre', device: 'Capteur porte chambre' },
      { room: 'Salon', device: 'Capteur humidité salon' },
      { room: 'Salon', device: 'Capteur température salon' },
      { room: 'No room', device: 'Détecteur de fumée' },
      { room: 'Chambre', device: 'Télécommande chambre' },
    ]);
  });

  it('should offer any room name to device.get-battery-levels of a home without rooms', async () => {
    const mcpHandler = buildBatteryMcpHandler();
    mcpHandler.gladys.room.getAll = stub().resolves([]);

    const tools = await mcpHandler.getAllTools();
    const batteryTool = tools.find((tool) => tool.intent === 'device.get-battery-levels');

    // An enum without "No room" would be empty, and match nothing.
    const batteryApiTool = mcpToolsToChatApiFormat(tools).find(
      (tool) => tool.function.name === 'device_get_battery_levels',
    );
    expect(batteryApiTool.function.parameters.properties.room).to.deep.equal({
      type: 'string',
      description: 'Room name, to get the battery levels of this room only. Leave empty to cover the whole home.',
    });

    const result = await batteryTool.cb({ room: 'No room' });
    expect(result.content[0].text).to.eq('toonmockdata');
    expect(mcpHandler.toon.firstCall.args[0].batteries.length).to.eq(5);
  });

  it('should flag device.get-battery-levels levels below the battery warning threshold', async () => {
    const mcpHandler = buildBatteryMcpHandler();
    mcpHandler.gladys.variable.getValue = stub().resolves('20');

    const tools = await mcpHandler.getAllTools();
    const batteryTool = tools.find((tool) => tool.intent === 'device.get-battery-levels');

    const allBatteriesResult = await batteryTool.cb({});
    expect(allBatteriesResult.content[0].text).to.eq('toonmockdata');
    expect(mcpHandler.gladys.variable.getValue.firstCall.args[0]).to.eq('DEVICE_BATTERY_LEVEL_WARNING_THRESHOLD');
    expect(mcpHandler.toon.firstCall.args[0].warning_threshold).to.eq(20);
    // A device that never reported a level is neither below nor above the threshold.
    expect(
      mcpHandler.toon.firstCall.args[0].batteries.map(({ device, value, below_warning_threshold: below }) => ({
        device,
        value,
        below,
      })),
    ).to.deep.equal([
      { device: 'Capteur porte chambre', value: 12, below: true },
      { device: 'Capteur humidité salon', value: 50, below: false },
      { device: 'Capteur température salon', value: 87, below: false },
      { device: 'Détecteur de fumée', value: null, below: undefined },
      { device: 'Télécommande chambre', value: null, below: undefined },
    ]);
  });

  it('should not compare a device.get-battery-levels level published in another unit to the threshold', async () => {
    const mcpHandler = buildBatteryMcpHandler([
      {
        selector: 'capteur-jardin',
        name: 'Capteur jardin',
        room: { selector: 'salon', name: 'Salon' },
        features: [
          {
            id: 'feature-battery-jardin',
            selector: 'capteur-jardin-battery',
            name: 'Batterie',
            category: 'battery',
            type: 'integer',
            last_value: 3.1,
            unit: 'volt',
          },
        ],
      },
      {
        selector: 'capteur-cave',
        name: 'Capteur cave',
        features: [
          {
            id: 'feature-battery-cave',
            selector: 'capteur-cave-battery',
            name: 'Batterie',
            category: 'battery',
            type: 'integer',
            last_value: 4,
            unit: null,
          },
        ],
      },
    ]);
    mcpHandler.gladys.variable.getValue = stub().resolves('20');

    const tools = await mcpHandler.getAllTools();
    const batteryTool = tools.find((tool) => tool.intent === 'device.get-battery-levels');

    const allBatteriesResult = await batteryTool.cb({});
    expect(allBatteriesResult.content[0].text).to.eq('toonmockdata');
    expect(mcpHandler.toon.firstCall.args[0].warning_threshold).to.eq(20);
    // The threshold is a percentage: a level published in volts, or without a unit at
    // all, is reported with its unit but never flagged as low.
    expect(
      mcpHandler.toon.firstCall.args[0].batteries
        .filter(({ device }) => ['Capteur jardin', 'Capteur cave'].includes(device))
        .map(({ device, value, unit, below_warning_threshold: below }) => ({ device, value, unit, below })),
    ).to.deep.equal([
      { device: 'Capteur jardin', value: 3.1, unit: 'volt', below: undefined },
      { device: 'Capteur cave', value: 4, unit: null, below: undefined },
    ]);
    // The percent levels are still compared to it.
    expect(
      mcpHandler.toon.firstCall.args[0].batteries.find(({ device }) => device === 'Capteur porte chambre')
        .below_warning_threshold,
    ).to.eq(true);
  });

  it('should tell device.get-battery-levels when the room or the device is unknown', async () => {
    const mcpHandler = buildBatteryMcpHandler();

    const tools = await mcpHandler.getAllTools();
    const batteryTool = tools.find((tool) => tool.intent === 'device.get-battery-levels');

    const unknownRoomResult = await batteryTool.cb({ room: 'Garage' });
    expect(mcpHandler.gladys.device.getBySelector.callCount).to.eq(0);
    expect(unknownRoomResult.content[0].text).to.eq(
      'device.get-battery-levels: "Garage" is not a room of this home, no battery level was read. ' +
        'Available rooms: Salon, Chambre, Cuisine. ' +
        'Call this tool again with one of them, or without the room parameter to cover the whole home.',
    );

    const unknownDeviceResult = await batteryTool.cb({ room: 'Salon', device: 'Capteur inconnu' });
    expect(mcpHandler.gladys.device.getBySelector.callCount).to.eq(0);
    expect(unknownDeviceResult.content[0].text).to.eq(
      'device.get-battery-levels: no device reporting a battery level matches "Capteur inconnu" in room "Salon". ' +
        'Devices reporting a battery level: Capteur température salon, Capteur porte chambre, Détecteur de fumée, ' +
        'Télécommande chambre, Capteur humidité salon. ' +
        'Do not report a battery level for a device that is absent from this list.',
    );

    const emptyRoomResult = await batteryTool.cb({ room: 'Cuisine' });
    expect(mcpHandler.gladys.device.getBySelector.callCount).to.eq(0);
    expect(emptyRoomResult.content[0].text).to.eq(
      'device.get-battery-levels: no device reporting a battery level is configured in room "Cuisine". ' +
        'No battery level exists for this query, do not report any value.',
    );
  });

  it('should tell camera.get-image when no camera of the room returned an image', async () => {
    const mcpHandler = buildBatteryMcpHandler();

    const tools = await mcpHandler.getAllTools();
    const cameraTool = tools.find((tool) => tool.intent === 'camera.get-image');

    // No enabled camera in the room, or none could take a picture nor had a recent one:
    // an empty result would let the model claim that a picture was sent.
    const result = await cameraTool.cb({ room: 'Cuisine' });
    expect(mcpHandler.gladys.device.camera.getLiveImagesInRoom.calledOnceWithExactly('room-3')).to.eq(true);
    expect(result.content).to.deep.equal([
      {
        type: 'text',
        text:
          'camera.get-image: no camera image available in room "Cuisine". ' +
          'No picture was sent to the user, do not say that one was taken.',
      },
    ]);
  });

  it('should tell camera.get-image the room names when the room sent by the model matches none', async () => {
    const mcpHandler = buildBatteryMcpHandler();

    const tools = await mcpHandler.getAllTools();
    const cameraTool = tools.find((tool) => tool.intent === 'camera.get-image');

    // The AI chat does not check the room against the enum: an invented or translated name
    // must not reach the cameras, and the model gets the names to ask again.
    const result = await cameraTool.cb({ room: 'Living room' });
    expect(mcpHandler.gladys.device.camera.getLiveImagesInRoom.called).to.eq(false);
    expect(result.content).to.deep.equal([
      {
        type: 'text',
        text: 'camera.get-image: room "Living room" not found. Available rooms: Salon, Chambre, Cuisine, No room.',
      },
    ]);
  });

  it('should ask camera.get-image for the cameras of no room when the model passes "No room"', async () => {
    const mcpHandler = buildBatteryMcpHandler();
    mcpHandler.gladys.device.camera.getLiveImagesInRoom = stub().resolves(['image/jpg;base64,NOROOM']);

    const tools = await mcpHandler.getAllTools();
    const cameraTool = tools.find((tool) => tool.intent === 'camera.get-image');

    const result = await cameraTool.cb({ room: 'No room' });
    expect(mcpHandler.gladys.device.camera.getLiveImagesInRoom.calledOnceWithExactly(null)).to.eq(true);
    expect(result.content).to.deep.equal([{ type: 'image', data: 'NOROOM', mimeType: 'image/jpeg' }]);
  });

  it('should not expose device.get-battery-levels without battery powered devices', async () => {
    const mcpHandler = buildBatteryMcpHandler();
    mcpHandler.gladys.device.get = stub().resolves([
      {
        selector: 'lampe-cuisine',
        name: 'Lampe cuisine',
        room: { selector: 'cuisine', name: 'Cuisine' },
        features: [
          {
            id: 'feature-lampe-cuisine',
            selector: 'lampe-cuisine-binary',
            name: 'On/Off',
            category: 'light',
            type: 'binary',
            last_value: 1,
          },
        ],
      },
    ]);

    const tools = await mcpHandler.getAllTools();
    expect(tools.find((tool) => tool.intent === 'device.get-battery-levels')).to.eq(undefined);
  });

  it('should return detailed scene.create errors for SequelizeValidationError and unknown errors', async () => {
    const mcpHandler = {
      serviceId: '7056e3d4-31cc-4d2a-bbdd-128cd49755e6',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().callsFake((feature) => ({
        value: feature.last_value,
        unit: feature.unit,
      })),
      findBySimilarity,
      gladys: {
        room: {
          getAll: stub().resolves([{ id: 'room-1', name: 'Salon', selector: 'salon' }]),
        },
        user: {
          get: stub().resolves([{ id: 'user-1', name: 'John', selector: 'john' }]),
        },
        house: {
          get: stub().resolves([{ id: 'house-1', name: 'Main house', selector: 'main-house' }]),
        },
        calendar: {
          get: stub().resolves([{ id: 'calendar-1', name: 'Family', selector: 'family-calendar' }]),
        },
        area: {
          get: stub().resolves([{ id: 'area-1', name: 'Home', selector: 'home-area' }]),
        },
        scene: {
          get: stub().resolves([]),
          create: stub(),
        },
        device: {
          get: stub().resolves([
            {
              selector: 'device-light-1',
              name: 'Living Room Light',
              room: { selector: 'salon', name: 'Living Room' },
              features: [
                {
                  id: 1,
                  selector: 'device-light-1-binary',
                  name: 'On/Off',
                  category: 'light',
                  type: 'binary',
                },
                {
                  id: 2,
                  selector: 'device-light-1-brightness',
                  name: 'Brightness',
                  category: 'light',
                  type: 'integer',
                },
              ],
            },
          ]),
          getBySelector: stub().resolves(null),
          setValue: stub().resolves(),
          getDeviceFeaturesAggregates: stub().resolves({ values: [] }),
          camera: {
            getLiveImagesInRoom: stub().resolves([]),
          },
        },
        event: {
          emit: fake(),
        },
      },
      levenshtein: {
        distance: stub().returns(0),
      },
      toon: stub().returns('toonmockdata'),
    };

    const tools = await mcpHandler.getAllTools();
    const sceneCreateTool = tools.find((tool) => tool.intent === 'scene.create');

    const sequelizeValidationError = new Error('Validation error');
    sequelizeValidationError.name = 'SequelizeValidationError';
    sequelizeValidationError.errors = [{ message: 'text is required' }, { message: 'user is required' }];
    mcpHandler.gladys.scene.create.rejects(sequelizeValidationError);

    let thrown = null;
    try {
      await sceneCreateTool.cb({
        name: 'Scene with invalid action payload',
        icon: 'bell',
        triggers: [{ type: 'system.start' }],
        actions: [[{ type: 'light.turn-on', devices: ['device-light-1'] }]],
      });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).to.be.an('error');
    expect(thrown.message).to.contain('scene.create failed (422): text is required; user is required');

    mcpHandler.gladys.scene.create.rejects(new Error('db down'));
    let unknownThrown = null;
    try {
      await sceneCreateTool.cb({
        name: 'Scene unknown error',
        icon: 'bell',
        triggers: [{ type: 'system.start' }],
        actions: [[{ type: 'light.turn-on', devices: ['device-light-1'] }]],
      });
    } catch (e) {
      unknownThrown = e;
    }
    expect(unknownThrown).to.be.an('error');
    expect(unknownThrown.message).to.eq('db down');
  });

  it('should tag every scene created by the AI with the AI generated scene tag', async () => {
    const mcpHandler = {
      serviceId: '7056e3d4-31cc-4d2a-bbdd-128cd49755e6',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().callsFake((feature) => ({
        value: feature.last_value,
        unit: feature.unit,
      })),
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves([{ id: 'room-1', name: 'Salon', selector: 'salon' }]) },
        user: { get: stub().resolves([{ id: 'user-1', name: 'John', selector: 'john' }]) },
        house: { get: stub().resolves([{ id: 'house-1', name: 'Main house', selector: 'main-house' }]) },
        calendar: { get: stub().resolves([{ id: 'calendar-1', name: 'Family', selector: 'family-calendar' }]) },
        area: { get: stub().resolves([{ id: 'area-1', name: 'Home', selector: 'home-area' }]) },
        scene: {
          get: stub().resolves([]),
          create: stub().resolves({ id: 'scene-id', name: 'Scene', selector: 'scene' }),
        },
        device: {
          get: stub().resolves([]),
          getBySelector: stub().resolves(null),
          setValue: stub().resolves(),
          getDeviceFeaturesAggregates: stub().resolves({ values: [] }),
          camera: {
            getLiveImagesInRoom: stub().resolves([]),
          },
        },
        event: { emit: fake() },
      },
      levenshtein: { distance: stub().returns(0) },
      toon: stub().returns('toonmockdata'),
    };

    const tools = await mcpHandler.getAllTools();
    const sceneCreateTool = tools.find((tool) => tool.intent === 'scene.create');
    const baseScene = {
      icon: 'bell',
      triggers: [{ type: 'system.start' }],
      actions: [[{ type: 'delay', unit: 'minutes', value: 45 }]],
    };

    // No tag provided by the model
    await sceneCreateTool.cb({ ...baseScene, name: 'Scene without tag' });
    expect(mcpHandler.gladys.scene.create.firstCall.args[0].tags).to.deep.equal([{ name: AI_GENERATED_SCENE_TAG }]);

    // Tags provided by the model are kept, and the AI tag is added
    await sceneCreateTool.cb({ ...baseScene, name: 'Scene with tags', tags: [{ name: 'lights' }] });
    expect(mcpHandler.gladys.scene.create.secondCall.args[0].tags).to.deep.equal([
      { name: 'lights' },
      { name: AI_GENERATED_SCENE_TAG },
    ]);

    // The AI tag is not duplicated: t_tag_scene has a composite primary key
    await sceneCreateTool.cb({
      ...baseScene,
      name: 'Scene already tagged by the model',
      tags: [{ name: AI_GENERATED_SCENE_TAG }, { name: 'lights' }],
    });
    expect(mcpHandler.gladys.scene.create.thirdCall.args[0].tags).to.deep.equal([
      { name: AI_GENERATED_SCENE_TAG },
      { name: 'lights' },
    ]);

    // Deduplication is case-insensitive, and the canonical casing wins: the scene
    // list filters on an exact tag name, so a scene tagged "ai" would be missed.
    await sceneCreateTool.cb({ ...baseScene, name: 'Scene tagged in lowercase', tags: [{ name: 'ai' }] });
    expect(mcpHandler.gladys.scene.create.getCall(3).args[0].tags).to.deep.equal([{ name: AI_GENERATED_SCENE_TAG }]);
  });

  describe('thermostat.set-schedule in scene.create', () => {
    const thermostat = {
      selector: 'living-room-thermostat',
      name: 'Living room',
      room: { name: 'Salon', selector: 'salon' },
      service: { name: 'thermostat' },
      features: [],
    };
    const climateDevice = {
      selector: 'netatmo-living-room',
      name: 'Netatmo',
      room: { name: 'Salon', selector: 'salon' },
      service: { name: 'netatmo' },
      features: [],
    };
    const buildHandler = (devices, thermostatService) => ({
      serviceId: '7056e3d4-31cc-4d2a-bbdd-128cd49755e6',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub(),
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves([{ id: 'room-1', name: 'Salon', selector: 'salon' }]) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([{ id: 'house-1', name: 'Main house', selector: 'main-house' }]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: {
          get: stub().resolves([]),
          create: stub().resolves({ id: 'scene-id', name: 'Scene', selector: 'scene' }),
        },
        device: {
          get: stub().resolves(devices),
          camera: { getLiveImagesInRoom: stub().resolves([]) },
        },
        service: { getService: stub().returns(thermostatService) },
        event: { emit: fake() },
      },
      levenshtein: { distance: stub().returns(0) },
      toon: stub().returns('toonmockdata'),
    });
    const createScene = (sceneCreateTool, action) =>
      sceneCreateTool.cb({
        name: 'Holidays',
        icon: 'bell',
        triggers: [{ type: 'system.start' }],
        actions: [[{ type: 'thermostat.set-schedule', ...action }]],
      });

    it('should only accept the Gladys thermostats and the existing schedules', async () => {
      const thermostatService = {
        device: {
          running: true,
          getSchedules: stub().resolves([{ selector: 'school-term' }, { selector: 'school-holidays' }]),
        },
      };
      const mcpHandler = buildHandler([thermostat, climateDevice], thermostatService);
      const tools = await mcpHandler.getAllTools();
      const sceneCreateTool = tools.find((tool) => tool.intent === 'scene.create');

      await createScene(sceneCreateTool, { devices: ['living-room-thermostat'], schedule: 'school-holidays' });
      expect(mcpHandler.gladys.scene.create.callCount).to.equal(1);

      const rejected = [
        { devices: ['netatmo-living-room'], schedule: 'school-holidays' },
        { devices: ['living-room-thermostat'], schedule: 'invented-schedule' },
      ];
      // eslint-disable-next-line no-restricted-syntax
      for (const action of rejected) {
        let thrown = null;
        try {
          // eslint-disable-next-line no-await-in-loop
          await createScene(sceneCreateTool, action);
        } catch (e) {
          thrown = e;
        }
        expect(thrown).to.be.an('error');
        expect(thrown.message).to.contain('scene.create validation failed (422)');
      }
      expect(mcpHandler.gladys.scene.create.callCount).to.equal(1);
    });

    it('should not ask for schedules when there is no thermostat', async () => {
      const mcpHandler = buildHandler([climateDevice], null);
      await mcpHandler.getAllTools();
      expect(mcpHandler.gladys.service.getService.called).to.equal(false);
    });

    it('should accept any schedule when the thermostat service is not running', async () => {
      const mcpHandler = buildHandler([thermostat], null);
      const tools = await mcpHandler.getAllTools();
      const sceneCreateTool = tools.find((tool) => tool.intent === 'scene.create');
      await createScene(sceneCreateTool, { devices: ['living-room-thermostat'], schedule: 'any-schedule' });
      expect(mcpHandler.gladys.service.getService.calledWith('thermostat')).to.equal(true);
      expect(mcpHandler.gladys.scene.create.callCount).to.equal(1);
    });

    // Rejected, the lookup took every MCP tool down with it.
    it('should accept any schedule when the schedules cannot be read', async () => {
      const thermostatService = {
        device: { running: true, getSchedules: stub().rejects(new Error('database locked')) },
      };
      const mcpHandler = buildHandler([thermostat], thermostatService);
      const tools = await mcpHandler.getAllTools();
      const sceneCreateTool = tools.find((tool) => tool.intent === 'scene.create');
      await createScene(sceneCreateTool, { devices: ['living-room-thermostat'], schedule: 'any-schedule' });
      expect(mcpHandler.gladys.scene.create.callCount).to.equal(1);
    });

    // A stopped service is still in the stateManager: only `running` says it runs.
    it('should not read the schedules of a thermostat service that is stopped', async () => {
      const thermostatService = { device: { running: false, getSchedules: stub().resolves([]) } };
      const mcpHandler = buildHandler([thermostat], thermostatService);
      const tools = await mcpHandler.getAllTools();
      const sceneCreateTool = tools.find((tool) => tool.intent === 'scene.create');
      await createScene(sceneCreateTool, { devices: ['living-room-thermostat'], schedule: 'any-schedule' });
      expect(thermostatService.device.getSchedules.called).to.equal(false);
      expect(mcpHandler.gladys.scene.create.callCount).to.equal(1);
    });
  });

  it('should reject scene.create when http.request action misses headers', async () => {
    const mcpHandler = {
      serviceId: '7056e3d4-31cc-4d2a-bbdd-128cd49755e6',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().callsFake((feature) => ({
        value: feature.last_value,
        unit: feature.unit,
      })),
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves([{ id: 'room-1', name: 'Salon', selector: 'salon' }]) },
        user: { get: stub().resolves([{ id: 'user-1', name: 'John', selector: 'john' }]) },
        house: { get: stub().resolves([{ id: 'house-1', name: 'Main house', selector: 'main-house' }]) },
        calendar: { get: stub().resolves([{ id: 'calendar-1', name: 'Family', selector: 'family-calendar' }]) },
        area: { get: stub().resolves([{ id: 'area-1', name: 'Home', selector: 'home-area' }]) },
        scene: {
          get: stub().resolves([]),
          create: stub().resolves({ id: 'scene-id' }),
        },
        device: {
          get: stub().resolves([]),
          getBySelector: stub().resolves(null),
          setValue: stub().resolves(),
          getDeviceFeaturesAggregates: stub().resolves({ values: [] }),
          camera: {
            getLiveImagesInRoom: stub().resolves([]),
          },
        },
        event: { emit: fake() },
      },
      levenshtein: { distance: stub().returns(0) },
      toon: stub().returns('toonmockdata'),
    };

    const tools = await mcpHandler.getAllTools();
    const sceneCreateTool = tools.find((tool) => tool.intent === 'scene.create');
    let thrown = null;
    try {
      await sceneCreateTool.cb({
        name: 'Scene invalid http headers',
        icon: 'bell',
        triggers: [{ type: 'system.start' }],
        actions: [[{ type: 'http.request', method: 'post', url: 'https://example.com/hook' }]],
      });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).to.be.an('error');
    expect(thrown.message).to.contain('scene.create validation failed (422)');
    expect(mcpHandler.gladys.scene.create.called).to.equal(false);
  });

  it('should cover helper branches for action type extraction and union flattening', () => {
    expect(extractProvidedActionTypes(null)).to.deep.equal([]);
    expect(extractProvidedActionTypes({ actions: [1, { type: 'a' }, ['x', { type: 'b' }]] })).to.deep.equal(['a', 'b']);

    expect(flattenUnionIssues(null)).to.deep.equal([]);
    expect(
      flattenUnionIssues({
        path: ['actions'],
        errors: [[{ path: ['0'], message: 'invalid 0' }], { path: ['1'], message: 'invalid 1' }],
      }),
    ).to.deep.equal([
      { path: 'actions.0', message: 'invalid 0' },
      { path: 'actions.1', message: 'invalid 1' },
    ]);
    expect(
      flattenUnionIssues({
        path: ['actions'],
        issues: [{ path: ['2'], message: 'invalid 2' }],
      }),
    ).to.deep.equal([{ path: 'actions.2', message: 'invalid 2' }]);
    expect(flattenUnionIssues({ path: ['actions'] })).to.deep.equal([]);
  });

  it('should reject mixed device turn-on-off targeting instead of widening to room category', async () => {
    const rooms = [
      { id: 'room-1', name: 'Salon', selector: 'salon' },
      { id: 'room-2', name: 'Chambre', selector: 'chambre' },
    ];
    const devices = [
      {
        selector: 'device-light-1',
        name: 'Living Room Light',
        room: { selector: 'salon', name: 'Salon' },
        features: [{ id: 1, selector: 'f-light', name: 'On/Off', category: 'light', type: 'binary' }],
      },
      {
        selector: 'device-switch-1',
        name: 'Room switch',
        room: { selector: 'chambre', name: 'Chambre' },
        features: [{ id: 2, selector: 'f-switch', name: 'On/Off', category: 'switch', type: 'binary' }],
      },
    ];
    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().returns({ value: 1 }),
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves(rooms) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves(devices),
          getBySelector: stub().resolves(devices[0]),
          setValue: stub().resolves(),
          getDeviceFeaturesAggregates: stub().resolves({ values: [] }),
          camera: { getLiveImagesInRoom: stub().resolves([]) },
        },
        event: { emit: fake() },
      },
      levenshtein: { distance: stub().returns(0) },
      toon: stub().returns('ok'),
    };

    const tools = await mcpHandler.getAllTools();
    const turnOnOffTool = tools.find((tool) => tool.intent === 'device.turn-on-off');

    const result = await turnOnOffTool.cb({
      action: 'off',
      device: 'Room switch',
      room: 'salon',
      device_category: 'light',
    });

    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(0);
    expect(result.content[0].text).to.eq(
      'device.turn-off: mixed targeting. Provide device name only, or both room and device_category without device.',
    );
  });

  it('should cover filtered-out feature branches in device state and turn-on-off tools', async () => {
    const rooms = [{ id: 'room-1', name: 'Salon', selector: 'salon' }];
    const devices = [
      {
        selector: 'device-mixed-1',
        name: 'Mixed Device',
        room: { selector: 'salon', name: 'Salon' },
        features: [
          { id: 1, selector: 'f-light', name: 'Light', category: 'light', type: 'binary', last_value: 1 },
          { id: 2, selector: 'f-switch', name: 'Switch', category: 'switch', type: 'binary', last_value: 0 },
        ],
      },
    ];
    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().callsFake((feature) => ({ value: feature.last_value })),
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves(rooms) },
        user: { get: stub().resolves([{ id: 'u1', name: 'John', selector: 'john' }]) },
        house: { get: stub().resolves([{ id: 'h1', name: 'House', selector: 'house' }]) },
        calendar: { get: stub().resolves([{ id: 'calendar-1', name: 'Family', selector: 'family-calendar' }]) },
        area: { get: stub().resolves([{ id: 'area-1', name: 'Home', selector: 'home-area' }]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves(devices),
          getBySelector: stub().resolves(devices[0]),
          setValue: stub().resolves(),
          getDeviceFeaturesAggregates: stub().resolves({ values: [] }),
          camera: { getLiveImagesInRoom: stub().resolves([]) },
        },
        event: { emit: fake() },
      },
      levenshtein: { distance: stub().returns(0) },
      toon: stub().returns('ok'),
    };

    const tools = await mcpHandler.getAllTools();
    await tools[3].cb({ room: 'salon', device_type: 'light' });
    await tools[4].cb({ action: 'off', room: 'salon', device_category: 'switch' });
    expect(mcpHandler.gladys.device.setValue.calledOnce).to.equal(true);
  });

  it('should run web.fetch and time.compare-times tools', async () => {
    const lookupStub = stub(dns.promises, 'lookup').resolves([{ address: '93.184.216.34', family: 4 }]);

    nock('http://example.com')
      .get('/hours')
      .reply(200, 'open 09:00-18:00', { 'Content-Type': 'text/plain' });

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().returns({ value: 1 }),
      findBySimilarity,
      toon: stub().callsFake((value) => JSON.stringify(value)),
      gladys: {
        room: { getAll: stub().resolves([{ id: 'room-1', name: 'Salon', selector: 'salon' }]) },
        user: { get: stub().resolves([{ id: 'user-1', name: 'John', selector: 'john' }]) },
        house: { get: stub().resolves([{ id: 'house-1', name: 'Home', selector: 'home' }]) },
        calendar: { get: stub().resolves([{ id: 'calendar-1', name: 'Family', selector: 'family-calendar' }]) },
        area: { get: stub().resolves([{ id: 'area-1', name: 'Home', selector: 'home-area' }]) },
        variable: {
          getValue: stub().callsFake((name) => {
            if (name === SYSTEM_VARIABLE_NAMES.TIMEZONE) {
              return Promise.resolve('Europe/Paris');
            }
            return Promise.resolve(null);
          }),
        },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves([
            {
              selector: 'speaker-1',
              name: 'Speaker',
              room: { selector: 'salon', name: 'Salon' },
              features: [
                {
                  id: 1,
                  selector: 'speaker-1-play',
                  name: 'Play notification',
                  category: 'music',
                  type: 'play_notification',
                },
              ],
            },
          ]),
          getBySelector: stub().resolves(null),
          setValue: stub().resolves(),
          getDeviceFeaturesAggregates: stub().resolves({ values: [] }),
          camera: { getLiveImagesInRoom: stub().resolves([]) },
        },
        event: { emit: fake() },
      },
      levenshtein: { distance: stub().returns(0) },
    };

    try {
      const tools = await mcpHandler.getAllTools('user-id');
      const webFetchTool = tools.find((tool) => tool.intent === 'web.fetch');
      const compareTimesTool = tools.find((tool) => tool.intent === 'time.compare-times');

      const fetchResult = await webFetchTool.cb({ url: 'http://example.com/hours' });
      expect(fetchResult.content[0].text).to.equal('open 09:00-18:00');

      const compareResult = await compareTimesTool.cb({
        operator: 'in_ranges',
        reference_time: '14:22',
        ranges: [{ start: '17:00', end: '22:00' }],
      });
      const parsedCompareResult = JSON.parse(compareResult.content[0].text);
      expect(parsedCompareResult.result).to.equal(false);
      expect(parsedCompareResult.next_range).to.deep.equal({ start: '17:00', end: '22:00' });
    } finally {
      lookupStub.restore();
      nock.cleanAll();
    }
  });

  it('should expose sensor.set-state for writable virtual sensors', async () => {
    const writableSensorDevice = {
      selector: 'virtual-ph-sensor',
      name: 'Virtual pH Sensor',
      service: { name: 'mqtt' },
      room: { selector: 'salon', name: 'Salon' },
      features: [
        {
          id: 10,
          selector: 'virtual-ph-sensor-ph',
          name: 'pH',
          category: 'level-sensor',
          type: 'decimal',
          read_only: true,
          last_value: 7.2,
        },
      ],
    };
    const writableTextDevice = {
      selector: 'virtual-plate-sensor',
      name: 'License Plate Sensor',
      service: { name: 'mqtt' },
      room: { selector: 'salon', name: 'Salon' },
      features: [
        {
          id: 11,
          selector: 'virtual-plate-sensor-text',
          name: 'Plate',
          category: 'text',
          type: 'text',
          read_only: true,
        },
      ],
    };

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves([{ id: 'room-1', name: 'Salon', selector: 'salon' }]) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves([writableSensorDevice, writableTextDevice]),
          setValue: stub().resolves(),
          saveState: stub().resolves(),
          saveStringState: stub().resolves(),
        },
      },
      levenshtein: { distance: stub().returns(0) },
    };

    const tools = await mcpHandler.getAllTools();
    const sensorSetStateTool = tools.find((tool) => tool.intent === 'sensor.set-state');

    expect(sensorSetStateTool).to.not.equal(undefined);
    expect(sensorSetStateTool.config.title).to.eq('Set sensor state');

    const numericResult = await sensorSetStateTool.cb({
      device: 'Virtual pH Sensor',
      value: 7.4,
    });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq(7.4);
    expect(mcpHandler.gladys.device.saveStringState.callCount).to.eq(0);
    expect(numericResult.content[0].text).to.eq('sensor.set-state: set Virtual pH Sensor / pH to 7.4');

    mcpHandler.gladys.device.setValue.resetHistory();

    const textResult = await sensorSetStateTool.cb({
      device: 'License Plate Sensor',
      value: 'AB-123-CD',
    });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq('AB-123-CD');
    // device.setValue persists string states of text features itself
    expect(mcpHandler.gladys.device.saveStringState.callCount).to.eq(0);
    expect(textResult.content[0].text).to.eq('sensor.set-state: set License Plate Sensor / Plate to AB-123-CD');
  });

  it('should save sensor state locally when setValue is unavailable', async () => {
    const writableSensorDevice = {
      selector: 'virtual-sensor',
      name: 'Virtual Sensor',
      service: { name: 'mqtt' },
      room: { selector: 'salon', name: 'Salon' },
      features: [
        {
          id: 12,
          selector: 'virtual-sensor-value',
          name: 'Value',
          category: 'temperature-sensor',
          type: 'decimal',
          read_only: true,
        },
      ],
    };

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves([{ id: 'room-1', name: 'Salon', selector: 'salon' }]) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves([writableSensorDevice]),
          setValue: stub().rejects(new Error('setValue unavailable')),
          saveState: stub().resolves(),
          saveStringState: stub().resolves(),
        },
      },
      levenshtein: { distance: stub().returns(0) },
    };

    const tools = await mcpHandler.getAllTools();
    const sensorSetStateTool = tools.find((tool) => tool.intent === 'sensor.set-state');

    await sensorSetStateTool.cb({
      device: 'Virtual Sensor',
      value: 21.5,
    });

    expect(mcpHandler.gladys.device.saveState.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.saveState.firstCall.args[1]).to.eq(21.5);
  });

  it('should validate sensor.set-state inputs and support explicit feature selection', async () => {
    const writableSensorDevice = {
      selector: 'virtual-multi-sensor',
      name: 'Virtual Multi Sensor',
      service: { name: 'mqtt' },
      room: { selector: 'salon', name: 'Salon' },
      features: [
        {
          id: 13,
          selector: 'virtual-multi-sensor-ph',
          name: 'pH',
          category: 'level-sensor',
          type: 'decimal',
          read_only: true,
        },
        {
          id: 14,
          selector: 'virtual-multi-sensor-temp',
          name: 'Temperature',
          category: 'temperature-sensor',
          type: 'decimal',
          read_only: true,
        },
      ],
    };

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves([{ id: 'room-1', name: 'Salon', selector: 'salon' }]) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves([writableSensorDevice]),
          setValue: stub().resolves(),
          saveState: stub().resolves(),
          saveStringState: stub().resolves(),
        },
      },
      levenshtein: { distance: stub().returns(0) },
    };

    const tools = await mcpHandler.getAllTools();
    const sensorSetStateTool = tools.find((tool) => tool.intent === 'sensor.set-state');

    let missingFeatureError = null;
    try {
      await sensorSetStateTool.cb({
        device: 'Virtual Multi Sensor',
        value: 7.1,
      });
    } catch (e) {
      missingFeatureError = e;
    }
    expect(missingFeatureError).to.be.an('error');
    expect(missingFeatureError.message).to.contain(
      'feature is required when device has multiple writable sensor features',
    );

    let invalidValueError = null;
    try {
      await sensorSetStateTool.cb({
        device: 'Virtual Multi Sensor',
        feature: 'pH',
        value: Number.NaN,
      });
    } catch (e) {
      invalidValueError = e;
    }
    expect(invalidValueError).to.be.an('error');
    expect(invalidValueError.message).to.contain('value must be a number for numeric sensors');

    let nonNumericStringError = null;
    try {
      await sensorSetStateTool.cb({
        device: 'Virtual Multi Sensor',
        feature: 'pH',
        value: 'abc',
      });
    } catch (e) {
      nonNumericStringError = e;
    }
    expect(nonNumericStringError).to.be.an('error');
    expect(nonNumericStringError.message).to.contain('value must be a number for numeric sensors');

    const explicitFeatureResult = await sensorSetStateTool.cb({
      device: 'Virtual Multi Sensor',
      feature: 'Temperature',
      value: 24.5,
    });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[1].name).to.eq('Temperature');
    expect(explicitFeatureResult.content[0].text).to.eq(
      'sensor.set-state: set Virtual Multi Sensor / Temperature to 24.5',
    );
  });

  it('should save string sensor state locally when setValue is unavailable', async () => {
    const writableTextDevice = {
      selector: 'virtual-plate-sensor',
      name: 'License Plate Sensor',
      service: { name: 'mqtt' },
      room: { selector: 'salon', name: 'Salon' },
      features: [
        {
          id: 15,
          selector: 'virtual-plate-sensor-text',
          name: 'Plate',
          category: 'text',
          type: 'text',
          read_only: true,
        },
      ],
    };

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves([{ id: 'room-1', name: 'Salon', selector: 'salon' }]) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves([writableTextDevice]),
          setValue: stub().rejects(new Error('setValue unavailable')),
          saveState: stub().resolves(),
          saveStringState: stub().resolves(),
        },
      },
      levenshtein: { distance: stub().returns(0) },
    };

    const tools = await mcpHandler.getAllTools();
    const sensorSetStateTool = tools.find((tool) => tool.intent === 'sensor.set-state');

    await sensorSetStateTool.cb({
      device: 'License Plate Sensor',
      value: 'EF-456-GH',
    });

    expect(mcpHandler.gladys.device.saveStringState.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.saveStringState.firstCall.args[2]).to.eq('EF-456-GH');
  });

  it('should reject feature names that belong to another device', async () => {
    const phSensorDevice = {
      selector: 'virtual-ph-sensor',
      name: 'Virtual pH Sensor',
      service: { name: 'mqtt' },
      room: { selector: 'salon', name: 'Salon' },
      features: [
        {
          id: 20,
          selector: 'virtual-ph-sensor-ph',
          name: 'pH',
          category: 'level-sensor',
          type: 'decimal',
          read_only: true,
        },
      ],
    };
    const plateSensorDevice = {
      selector: 'virtual-plate-sensor',
      name: 'License Plate Sensor',
      service: { name: 'mqtt' },
      room: { selector: 'salon', name: 'Salon' },
      features: [
        {
          id: 21,
          selector: 'virtual-plate-sensor-text',
          name: 'Plate',
          category: 'text',
          type: 'text',
          read_only: true,
        },
      ],
    };

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves([{ id: 'room-1', name: 'Salon', selector: 'salon' }]) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves([phSensorDevice, plateSensorDevice]),
          setValue: stub().resolves(),
          saveState: stub().resolves(),
          saveStringState: stub().resolves(),
        },
      },
      levenshtein: { distance: stub().returns(4) },
    };

    const tools = await mcpHandler.getAllTools();
    const sensorSetStateTool = tools.find((tool) => tool.intent === 'sensor.set-state');

    let crossDeviceFeatureError = null;
    try {
      await sensorSetStateTool.cb({
        device: 'Virtual pH Sensor',
        feature: 'Plate',
        value: 7.2,
      });
    } catch (e) {
      crossDeviceFeatureError = e;
    }

    expect(crossDeviceFeatureError).to.be.an('error');
    expect(crossDeviceFeatureError.message).to.contain('feature "Plate" is not available on device Virtual pH Sensor');
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(0);
  });

  it('should not expose sensor.set-state for physical sensors from other integrations', async () => {
    const mqttVirtualSensor = {
      selector: 'virtual-ph-sensor',
      name: 'Virtual pH Sensor',
      service: { name: 'mqtt' },
      room: { selector: 'salon', name: 'Salon' },
      features: [
        {
          id: 30,
          selector: 'virtual-ph-sensor-ph',
          name: 'pH',
          category: 'level-sensor',
          type: 'decimal',
          read_only: true,
        },
      ],
    };
    const physicalTemperatureSensor = {
      selector: 'zigbee-temp-1',
      name: 'Living Room Temperature',
      service: { name: 'zigbee2mqtt' },
      room: { selector: 'salon', name: 'Salon' },
      features: [
        {
          id: 31,
          selector: 'zigbee-temp-1-temp',
          name: 'Temperature',
          category: 'temperature-sensor',
          type: 'decimal',
          read_only: true,
        },
      ],
    };

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves([{ id: 'room-1', name: 'Salon', selector: 'salon' }]) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves([mqttVirtualSensor, physicalTemperatureSensor]),
          setValue: stub().resolves(),
          saveState: stub().resolves(),
          saveStringState: stub().resolves(),
        },
      },
      levenshtein: { distance: stub().returns(0) },
    };

    const tools = await mcpHandler.getAllTools();
    const sensorSetStateTool = tools.find((tool) => tool.intent === 'sensor.set-state');

    expect(sensorSetStateTool).to.not.equal(undefined);
    expect(sensorSetStateTool.config.inputSchema.device.options).to.deep.equal(['Virtual pH Sensor']);
  });

  it('should not register sensor.set-state when only physical sensors are available', async () => {
    const physicalTemperatureSensor = {
      selector: 'hue-temp-1',
      name: 'Living Room Temperature',
      service: { name: 'philips-hue' },
      room: { selector: 'salon', name: 'Salon' },
      features: [
        {
          id: 32,
          selector: 'hue-temp-1-temp',
          name: 'Temperature',
          category: 'temperature-sensor',
          type: 'decimal',
          read_only: true,
        },
      ],
    };

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves([{ id: 'room-1', name: 'Salon', selector: 'salon' }]) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves([physicalTemperatureSensor]),
          setValue: stub().resolves(),
          saveState: stub().resolves(),
          saveStringState: stub().resolves(),
        },
      },
      levenshtein: { distance: stub().returns(0) },
    };

    const tools = await mcpHandler.getAllTools();
    const sensorSetStateTool = tools.find((tool) => tool.intent === 'sensor.set-state');

    expect(sensorSetStateTool).to.equal(undefined);
  });

  it('should not expose sensor.set-state for actuators (read_only false)', async () => {
    const devices = [
      {
        selector: 'virtual-ph-sensor',
        name: 'Virtual pH Sensor',
        service: { name: 'mqtt' },
        room: { selector: 'salon', name: 'Salon' },
        features: [
          {
            id: 10,
            selector: 'virtual-ph-sensor-ph',
            name: 'pH',
            category: 'level-sensor',
            type: 'decimal',
            read_only: true,
          },
        ],
      },
      {
        selector: 'actuator-valve',
        name: 'Pool Valve',
        room: { selector: 'salon', name: 'Salon' },
        features: [
          {
            id: 17,
            selector: 'actuator-valve-switch',
            name: 'Valve',
            category: 'switch',
            type: 'binary',
            read_only: false,
          },
        ],
      },
    ];

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves([{ id: 'room-1', name: 'Salon', selector: 'salon' }]) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves(devices),
          setValue: stub().resolves(),
          saveState: stub().resolves(),
          saveStringState: stub().resolves(),
        },
      },
      levenshtein: { distance: stub().returns(0) },
    };

    const tools = await mcpHandler.getAllTools();
    const sensorSetStateTool = tools.find((tool) => tool.intent === 'sensor.set-state');

    expect(sensorSetStateTool).to.not.equal(undefined);
    expect(sensorSetStateTool.config.inputSchema.device.options).to.deep.equal(['Virtual pH Sensor']);
  });

  it('should expose sensor.set-state for read-only virtual sensors', async () => {
    const writableTextDevice = {
      selector: 'virtual-plate-sensor',
      name: 'License Plate Sensor',
      service: { name: 'mqtt' },
      room: { selector: 'salon', name: 'Salon' },
      features: [
        {
          id: 16,
          selector: 'virtual-plate-sensor-text',
          name: 'Plate',
          category: 'text',
          type: 'text',
          read_only: true,
        },
      ],
    };

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves([{ id: 'room-1', name: 'Salon', selector: 'salon' }]) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves([writableTextDevice]),
          setValue: stub().resolves(),
          saveState: stub().resolves(),
          saveStringState: stub().resolves(),
        },
      },
      levenshtein: { distance: stub().returns(0) },
    };

    const tools = await mcpHandler.getAllTools();
    const sensorSetStateTool = tools.find((tool) => tool.intent === 'sensor.set-state');

    expect(sensorSetStateTool).to.not.equal(undefined);

    await sensorSetStateTool.cb({
      device: 'License Plate Sensor',
      value: 'AB-123-CD',
    });

    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq('AB-123-CD');
    // device.setValue persists string states of text features itself
    expect(mcpHandler.gladys.device.saveStringState.callCount).to.eq(0);
  });

  it('should expose shutters in home schema and device.set-shutter tool', async () => {
    const rooms = [{ id: 'room-1', name: 'Salon', selector: 'salon' }];
    const shutterDevice = {
      selector: 'device-shutter-1',
      name: 'Living Room Shutter',
      room: { selector: 'salon', name: 'Salon' },
      features: [
        {
          id: 1,
          selector: 'device-shutter-1-state',
          name: 'State',
          category: 'shutter',
          type: 'state',
          last_value: COVER_STATE.CLOSE,
        },
        {
          id: 2,
          selector: 'device-shutter-1-position',
          name: 'Position',
          category: 'shutter',
          type: 'position',
          last_value: 0,
          unit: 'percent',
        },
      ],
    };

    const mcpHandler = {
      serviceId: 'test',
      getAllResources,
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().callsFake((feature) => ({
        value: feature.last_value,
        unit: feature.unit,
      })),
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves(rooms) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves([shutterDevice]),
          getBySelector: stub().resolves(shutterDevice),
          setValue: stub().resolves(),
          getDeviceFeaturesAggregates: stub().resolves({ values: [] }),
          camera: { getLiveImagesInRoom: stub().resolves([]) },
        },
        event: { emit: fake() },
      },
      levenshtein: { distance: stub().returns(0) },
      toon: stub().returns('toonmockdata'),
    };

    const resources = await mcpHandler.getAllResources();
    const homeSchema = JSON.parse((await resources[0].cb({ href: 'schema://home' })).contents[0].text);

    expect(homeSchema.salon.devices['device-shutter-1']).to.deep.equal({
      name: 'Living Room Shutter',
      selector: 'device-shutter-1',
      features: [
        {
          name: 'State',
          selector: 'device-shutter-1-state',
          category: 'shutter',
          type: 'state',
          access: ['write', 'read'],
        },
        {
          name: 'Position',
          selector: 'device-shutter-1-position',
          category: 'shutter',
          type: 'position',
          access: ['write', 'read'],
        },
      ],
    });

    const tools = await mcpHandler.getAllTools();
    const setShutterTool = tools.find((tool) => tool.intent === 'device.set-shutter');
    const getStateTool = tools.find((tool) => tool.intent === 'device.get-state');

    expect(setShutterTool).to.not.equal(undefined);

    const openResult = await setShutterTool.cb({ action: 'open', device: 'Living Room Shutter' });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[1].type).to.eq('state');
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq(COVER_STATE.OPEN);
    expect(openResult.content[0].text).to.eq('device.set-shutter: open command sent for Living Room Shutter');

    mcpHandler.gladys.device.setValue.resetHistory();

    const positionResult = await setShutterTool.cb({ position: 50, device: 'Living Room Shutter' });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[1].type).to.eq('position');
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq(50);
    expect(positionResult.content[0].text).to.eq(
      'device.set-shutter: position 50% command sent for Living Room Shutter',
    );

    const stateResult = await getStateTool.cb({ room: 'salon', device_type: 'shutter' });
    expect(stateResult.content[0].text).to.eq('toonmockdata');
  });

  it('should merge shutter features into an existing device in home schema', async () => {
    const rooms = [{ id: 'room-1', name: 'Salon', selector: 'salon' }];
    const combinedDevice = {
      selector: 'device-combined-shutter',
      name: 'Smart Shutter',
      room: { selector: 'salon' },
      features: [
        {
          id: 1,
          selector: 'device-combined-shutter-temp',
          name: 'Temperature',
          category: 'temperature-sensor',
          type: 'decimal',
        },
        {
          id: 2,
          selector: 'device-combined-shutter-state',
          name: 'State',
          category: 'shutter',
          type: 'state',
        },
      ],
    };

    const mcpHandler = {
      serviceId: 'test',
      getAllResources,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      gladys: {
        room: { getAll: stub().resolves(rooms) },
        device: { get: stub().resolves([combinedDevice]) },
      },
    };

    const resources = await mcpHandler.getAllResources();
    const homeSchema = JSON.parse((await resources[0].cb({ href: 'schema://home' })).contents[0].text);

    expect(homeSchema.salon.devices['device-combined-shutter'].features).to.deep.equal([
      {
        name: 'Temperature',
        selector: 'device-combined-shutter-temp',
        category: 'temperature-sensor',
        type: 'decimal',
        access: ['read'],
      },
      {
        name: 'State',
        selector: 'device-combined-shutter-state',
        category: 'shutter',
        type: 'state',
        access: ['write', 'read'],
      },
    ]);
  });

  it('should cover device.set-shutter error and filtering branches', async () => {
    const rooms = [
      { id: 'room-1', name: 'Salon', selector: 'salon' },
      { id: 'room-2', name: 'Chambre', selector: 'chambre' },
    ];
    const shutterDevices = [
      {
        selector: 'device-shutter-salon',
        name: 'Salon Shutter',
        room: { selector: 'salon', name: 'Salon' },
        features: [
          { id: 1, selector: 'f-state', name: 'State', category: 'shutter', type: 'state' },
          { id: 2, selector: 'f-position', name: 'Position', category: 'shutter', type: 'position' },
        ],
      },
      {
        selector: 'device-curtain-chambre',
        name: 'Bedroom Curtain',
        room: { selector: 'chambre', name: 'Chambre' },
        features: [
          { id: 3, selector: 'c-state', name: 'State', category: 'curtain', type: 'state' },
          { id: 4, selector: 'c-position', name: 'Position', category: 'curtain', type: 'position' },
        ],
      },
    ];

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().returns({ value: 0 }),
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves(rooms) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves(shutterDevices),
          getBySelector: stub().resolves(shutterDevices[0]),
          setValue: stub().resolves(),
          getDeviceFeaturesAggregates: stub().resolves({ values: [] }),
          camera: { getLiveImagesInRoom: stub().resolves([]) },
        },
        event: { emit: fake() },
      },
      levenshtein: { distance: stub().returns(10) },
      toon: stub().returns('ok'),
    };

    const tools = await mcpHandler.getAllTools();
    const setShutterTool = tools.find((tool) => tool.intent === 'device.set-shutter');

    const missingArgsResult = await setShutterTool.cb({});
    expect(missingArgsResult.content[0].text).to.eq('device.set-shutter: action or position is required');

    const unknownDeviceResult = await setShutterTool.cb({ action: 'open', device: 'Unknown Shutter' });
    expect(unknownDeviceResult.content[0].text).to.eq('device.set-shutter: no device found');

    const noDeviceInRoomResult = await setShutterTool.cb({
      action: 'close',
      room: 'chambre',
      device_category: 'shutter',
    });
    expect(noDeviceInRoomResult.content[0].text).to.eq('device.set-shutter: no device found');

    mcpHandler.gladys.device.setValue.resetHistory();

    const roomCategoryResult = await setShutterTool.cb({
      action: 'stop',
      room: 'chambre',
      device_category: 'curtain',
    });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[0].name).to.eq('Bedroom Curtain');
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq(COVER_STATE.STOP);
    expect(roomCategoryResult.content[0].text).to.eq('device.set-shutter: stop command sent for Bedroom Curtain');

    mcpHandler.gladys.device.setValue.resetHistory();

    const roomResult = await setShutterTool.cb({ action: 'close', room: 'salon' });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[0].name).to.eq('Salon Shutter');
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq(COVER_STATE.CLOSE);
    expect(roomResult.content[0].text).to.eq('device.set-shutter: close command sent for Salon Shutter');

    mcpHandler.gladys.device.setValue.resetHistory();

    const combinedResult = await setShutterTool.cb({
      action: 'open',
      position: 75,
      device: 'Salon Shutter',
    });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(2);
    expect(combinedResult.content[0].text).to.eq(
      'device.set-shutter: position 75% and open command sent for Salon Shutter',
    );
  });

  it('should report when device.set-shutter cannot dispatch a matching feature', async () => {
    const rooms = [{ id: 'room-1', name: 'Salon', selector: 'salon' }];
    const stateOnlyShutter = {
      selector: 'device-shutter-state-only',
      name: 'State Only Shutter',
      room: { selector: 'salon', name: 'Salon' },
      features: [{ id: 1, selector: 'f-state', name: 'State', category: 'shutter', type: 'state' }],
    };
    const positionOnlyShutter = {
      selector: 'device-shutter-position-only',
      name: 'Position Only Shutter',
      room: { selector: 'salon', name: 'Salon' },
      features: [{ id: 2, selector: 'f-position', name: 'Position', category: 'shutter', type: 'position' }],
    };

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().returns({ value: 0 }),
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves(rooms) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves([stateOnlyShutter, positionOnlyShutter]),
          setValue: stub().resolves(),
          getDeviceFeaturesAggregates: stub().resolves({ values: [] }),
          camera: { getLiveImagesInRoom: stub().resolves([]) },
        },
        event: { emit: fake() },
      },
      levenshtein: { distance: stub().returns(10) },
      toon: stub().returns('ok'),
    };

    const tools = await mcpHandler.getAllTools();
    const setShutterTool = tools.find((tool) => tool.intent === 'device.set-shutter');

    const missingPositionResult = await setShutterTool.cb({
      position: 50,
      device: 'State Only Shutter',
    });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(0);
    expect(missingPositionResult.content[0].text).to.eq(
      'device.set-shutter: no command sent, no matching feature on State Only Shutter (missing position feature)',
    );

    const missingStateResult = await setShutterTool.cb({
      action: 'open',
      device: 'Position Only Shutter',
    });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(0);
    expect(missingStateResult.content[0].text).to.eq(
      'device.set-shutter: no command sent, no matching feature on Position Only Shutter (missing state feature)',
    );

    mcpHandler.gladys.device.setValue.resetHistory();

    const partialResult = await setShutterTool.cb({
      action: 'open',
      position: 50,
      device: 'State Only Shutter',
    });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(partialResult.content[0].text).to.eq(
      'device.set-shutter: open command sent for State Only Shutter; could not dispatch for State Only Shutter (missing position feature)',
    );
  });

  it('should expose light control features in home schema and device.set-light tool', async () => {
    const rooms = [{ id: 'room-1', name: 'Salon', selector: 'salon' }];
    const rgbLightDevice = {
      selector: 'device-light-rgb',
      name: 'Living Room Light',
      room: { selector: 'salon', name: 'Salon' },
      features: [
        {
          id: 1,
          selector: 'device-light-rgb-binary',
          name: 'On/Off',
          category: 'light',
          type: 'binary',
          last_value: 1,
        },
        {
          id: 2,
          selector: 'device-light-rgb-brightness',
          name: 'Brightness',
          category: 'light',
          type: 'brightness',
          min: 0,
          max: 254,
          last_value: 254,
        },
        {
          id: 3,
          selector: 'device-light-rgb-color',
          name: 'Color',
          category: 'light',
          type: 'color',
          min: 0,
          max: 16777215,
          last_value: 255,
        },
        {
          id: 4,
          selector: 'device-light-rgb-temperature',
          name: 'Color temperature',
          category: 'light',
          type: 'temperature',
          min: 153,
          max: 500,
          last_value: 250,
        },
      ],
    };
    const colorStripDevice = {
      selector: 'device-color-strip',
      name: 'Color Strip',
      room: { selector: 'salon', name: 'Salon' },
      features: [
        {
          id: 5,
          selector: 'device-color-strip-color',
          name: 'Color',
          category: 'light',
          type: 'color',
          min: 0,
          max: 16777215,
          last_value: 65280,
        },
      ],
    };
    const noRoomLightDevice = {
      selector: 'device-light-no-room',
      name: 'No Room Light',
      room: null,
      features: [
        {
          id: 6,
          selector: 'device-light-no-room-brightness',
          name: 'Brightness',
          category: 'light',
          type: 'brightness',
          min: 0,
          max: 100,
          last_value: 100,
        },
      ],
    };

    const mcpHandler = {
      serviceId: 'test',
      getAllResources,
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().callsFake((feature) => ({
        value: feature.last_value,
        unit: feature.unit,
      })),
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves(rooms) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves([rgbLightDevice, colorStripDevice, noRoomLightDevice]),
          getBySelector: stub().callsFake(async (selector) => {
            return [rgbLightDevice, colorStripDevice, noRoomLightDevice].find((d) => d.selector === selector);
          }),
          setValue: stub().resolves(),
          getDeviceFeaturesAggregates: stub().resolves({ values: [] }),
          camera: { getLiveImagesInRoom: stub().resolves([]) },
        },
        event: { emit: fake() },
      },
      levenshtein: { distance: stub().returns(0) },
      toon: stub().returns('toonmockdata'),
    };

    const resources = await mcpHandler.getAllResources();
    const homeSchema = JSON.parse((await resources[0].cb({ href: 'schema://home' })).contents[0].text);

    // Light control features are merged with the existing binary feature of the device.
    expect(homeSchema.salon.devices['device-light-rgb'].features).to.deep.equal([
      {
        name: 'On/Off',
        selector: 'device-light-rgb-binary',
        category: 'light',
        type: 'binary',
        access: ['write', 'read'],
      },
      {
        name: 'Brightness',
        selector: 'device-light-rgb-brightness',
        category: 'light',
        type: 'brightness',
        access: ['write', 'read'],
      },
      {
        name: 'Color',
        selector: 'device-light-rgb-color',
        category: 'light',
        type: 'color',
        access: ['write', 'read'],
      },
      {
        name: 'Color temperature',
        selector: 'device-light-rgb-temperature',
        category: 'light',
        type: 'temperature',
        access: ['write', 'read'],
      },
    ]);

    // Device without room is listed under the "no-room" entry.
    expect(homeSchema['no-room'].devices).to.have.property('device-light-no-room');

    // Device without binary feature is added as a standalone entry.
    expect(homeSchema.salon.devices['device-color-strip']).to.deep.equal({
      name: 'Color Strip',
      selector: 'device-color-strip',
      features: [
        {
          name: 'Color',
          selector: 'device-color-strip-color',
          category: 'light',
          type: 'color',
          access: ['write', 'read'],
        },
      ],
    });

    const tools = await mcpHandler.getAllTools();
    const setLightTool = tools.find((tool) => tool.intent === 'device.set-light');
    const getStateTool = tools.find((tool) => tool.intent === 'device.get-state');

    expect(setLightTool).to.not.equal(undefined);

    const setLightApiTool = mcpToolsToChatApiFormat(tools).find((tool) => tool.function.name === 'device_set_light');
    expect(setLightApiTool.function.parameters.properties).to.have.all.keys(
      'brightness',
      'color',
      'temperature',
      'device',
      'room',
    );

    const brightnessResult = await setLightTool.cb({ brightness: 30, device: 'Living Room Light' });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[1].type).to.eq('brightness');
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq(76); // 30% of 0-254
    expect(brightnessResult.content[0].text).to.eq(
      'device.set-light: brightness 30% command sent for Living Room Light',
    );

    mcpHandler.gladys.device.setValue.resetHistory();

    const colorResult = await setLightTool.cb({ color: '#0000FF', device: 'Living Room Light' });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[1].type).to.eq('color');
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq(255);
    expect(colorResult.content[0].text).to.eq('device.set-light: color #0000FF command sent for Living Room Light');

    mcpHandler.gladys.device.setValue.resetHistory();

    const temperatureResult = await setLightTool.cb({ temperature: 4000, device: 'Living Room Light' });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[1].type).to.eq('temperature');
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq(250); // 4000K = 250 mired
    expect(temperatureResult.content[0].text).to.eq(
      'device.set-light: temperature 4000K command sent for Living Room Light',
    );

    mcpHandler.gladys.device.setValue.resetHistory();

    const combinedResult = await setLightTool.cb({
      brightness: 100,
      color: '00FF00',
      temperature: 2700,
      device: 'Living Room Light',
    });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(3);
    const setValues = mcpHandler.gladys.device.setValue.getCalls().map((call) => [call.args[1].type, call.args[2]]);
    expect(setValues).to.deep.equal([
      ['brightness', 254],
      ['color', 65280],
      ['temperature', 370], // 2700K = 370 mired
    ]);
    expect(combinedResult.content[0].text).to.eq(
      'device.set-light: brightness 100% and color 00FF00 and temperature 2700K command sent for Living Room Light',
    );

    mcpHandler.gladys.device.setValue.resetHistory();

    const noRoomResult = await setLightTool.cb({ brightness: 10, room: 'No room' });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[0].name).to.eq('No Room Light');
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq(10);
    expect(noRoomResult.content[0].text).to.eq('device.set-light: brightness 10% command sent for No Room Light');

    const stateResult = await getStateTool.cb({ room: 'Salon', device_type: 'light' });
    expect(stateResult.content[0].text).to.eq('toonmockdata');
    const states = mcpHandler.toon.lastCall.args[0];
    const stateFeatureNames = states.map((state) => state.feature);
    expect(stateFeatureNames).to.include.members(['On/Off', 'Brightness', 'Color', 'Color temperature']);
  });

  it('should cover device.set-light error and filtering branches', async () => {
    const rooms = [
      { id: 'room-1', name: 'Salon', selector: 'salon' },
      { id: 'room-2', name: 'Chambre', selector: 'chambre' },
      { id: 'room-3', name: 'Cuisine', selector: 'cuisine' },
    ];
    const lightDevices = [
      {
        selector: 'device-light-salon',
        name: 'Salon Light',
        room: { selector: 'salon', name: 'Salon' },
        features: [
          {
            id: 1,
            selector: 's-brightness',
            name: 'Brightness',
            category: 'light',
            type: 'brightness',
            min: 0,
            max: 100,
          },
          { id: 2, selector: 's-color', name: 'Color', category: 'light', type: 'color', min: 0, max: 16777215 },
          {
            id: 3,
            selector: 's-temperature',
            name: 'Temperature',
            category: 'light',
            type: 'temperature',
            min: 153,
            max: 500,
          },
        ],
      },
      {
        selector: 'device-light-chambre',
        name: 'Bedroom Light',
        room: { selector: 'chambre', name: 'Chambre' },
        features: [
          {
            id: 4,
            selector: 'c-brightness',
            name: 'Brightness',
            category: 'light',
            type: 'brightness',
            min: 0,
            max: 100,
          },
        ],
      },
    ];

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().returns({ value: 0 }),
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves(rooms) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves(lightDevices),
          getBySelector: stub().resolves(lightDevices[0]),
          setValue: stub().resolves(),
          getDeviceFeaturesAggregates: stub().resolves({ values: [] }),
          camera: { getLiveImagesInRoom: stub().resolves([]) },
        },
        event: { emit: fake() },
      },
      levenshtein: { distance: stub().returns(10) },
      toon: stub().returns('ok'),
    };

    const tools = await mcpHandler.getAllTools();
    const setLightTool = tools.find((tool) => tool.intent === 'device.set-light');

    const missingValuesResult = await setLightTool.cb({ device: 'Salon Light' });
    expect(missingValuesResult.content[0].text).to.eq('device.set-light: brightness, color or temperature is required');

    const missingTargetResult = await setLightTool.cb({ brightness: 50 });
    expect(missingTargetResult.content[0].text).to.eq('device.set-light: device or room is required');

    const unknownDeviceResult = await setLightTool.cb({ brightness: 50, device: 'Unknown Light' });
    expect(unknownDeviceResult.content[0].text).to.eq('device.set-light: no device found');

    const noDeviceInRoomResult = await setLightTool.cb({ brightness: 50, room: 'Cuisine' });
    expect(noDeviceInRoomResult.content[0].text).to.eq('device.set-light: no device found');

    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(0);

    const roomResult = await setLightTool.cb({ brightness: 50, room: 'Chambre' });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[0].name).to.eq('Bedroom Light');
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq(50);
    expect(roomResult.content[0].text).to.eq('device.set-light: brightness 50% command sent for Bedroom Light');

    mcpHandler.gladys.device.setValue.resetHistory();

    const roomAndDeviceResult = await setLightTool.cb({ color: '#FF0000', room: 'Salon', device: 'Salon Light' });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(mcpHandler.gladys.device.setValue.firstCall.args[0].name).to.eq('Salon Light');
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq(16711680);
    expect(roomAndDeviceResult.content[0].text).to.eq('device.set-light: color #FF0000 command sent for Salon Light');

    mcpHandler.gladys.device.setValue.resetHistory();

    // 10000K = 100 mired, clamped to feature min (153 mired).
    const coolClampResult = await setLightTool.cb({ temperature: 10000, device: 'Salon Light' });
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq(153);
    expect(coolClampResult.content[0].text).to.eq('device.set-light: temperature 10000K command sent for Salon Light');

    mcpHandler.gladys.device.setValue.resetHistory();

    // 1000K = 1000 mired, clamped to feature max (500 mired).
    const warmClampResult = await setLightTool.cb({ temperature: 1000, device: 'Salon Light' });
    expect(mcpHandler.gladys.device.setValue.firstCall.args[2]).to.eq(500);
    expect(warmClampResult.content[0].text).to.eq('device.set-light: temperature 1000K command sent for Salon Light');
  });

  it('should report when device.set-light cannot dispatch a matching feature', async () => {
    const rooms = [{ id: 'room-1', name: 'Salon', selector: 'salon' }];
    const brightnessOnlyLight = {
      selector: 'device-light-brightness-only',
      name: 'Brightness Only Light',
      room: { selector: 'salon', name: 'Salon' },
      features: [
        {
          id: 1,
          selector: 'b-brightness',
          name: 'Brightness',
          category: 'light',
          type: 'brightness',
          min: 0,
          max: 100,
        },
      ],
    };
    const colorOnlyLight = {
      selector: 'device-light-color-only',
      name: 'Color Only Light',
      room: { selector: 'salon', name: 'Salon' },
      features: [
        { id: 2, selector: 'c-color', name: 'Color', category: 'light', type: 'color', min: 0, max: 16777215 },
      ],
    };

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().returns({ value: 0 }),
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves(rooms) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves([brightnessOnlyLight, colorOnlyLight]),
          setValue: stub().resolves(),
          getDeviceFeaturesAggregates: stub().resolves({ values: [] }),
          camera: { getLiveImagesInRoom: stub().resolves([]) },
        },
        event: { emit: fake() },
      },
      levenshtein: { distance: stub().returns(10) },
      toon: stub().returns('ok'),
    };

    const tools = await mcpHandler.getAllTools();
    const setLightTool = tools.find((tool) => tool.intent === 'device.set-light');

    const missingColorResult = await setLightTool.cb({ color: '#123456', device: 'Brightness Only Light' });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(0);
    expect(missingColorResult.content[0].text).to.eq(
      'device.set-light: no command sent, no matching feature on Brightness Only Light (missing color feature)',
    );

    const missingBrightnessAndTemperatureResult = await setLightTool.cb({
      brightness: 20,
      temperature: 3000,
      device: 'Color Only Light',
    });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(0);
    expect(missingBrightnessAndTemperatureResult.content[0].text).to.eq(
      'device.set-light: no command sent, no matching feature on Color Only Light (missing brightness and temperature feature)',
    );

    const partialResult = await setLightTool.cb({
      brightness: 20,
      color: '#FF0000',
      device: 'Brightness Only Light',
    });
    expect(mcpHandler.gladys.device.setValue.callCount).to.eq(1);
    expect(partialResult.content[0].text).to.eq(
      'device.set-light: brightness 20% command sent for Brightness Only Light; could not dispatch for Brightness Only Light (missing color feature)',
    );
  });

  it('should tell device.get-state that no device is configured instead of returning an empty list', async () => {
    const rooms = [
      { id: 'room-1', name: 'Salon', selector: 'salon' },
      { id: 'room-2', name: 'Cuisine', selector: 'cuisine' },
    ];

    // The humidity sensor lives in the living room, the kitchen has none.
    const humiditySensor = {
      selector: 'capteur-salon',
      name: 'Capteur salon',
      room: { selector: 'salon', name: 'Salon' },
      features: [
        {
          id: 'feature-humidity',
          selector: 'capteur-salon-humidity',
          name: 'Humidité',
          category: 'humidity-sensor',
          type: 'decimal',
          unit: '%',
          last_value: 52,
        },
      ],
    };

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().callsFake((feature) => ({
        value: feature.last_value,
        unit: feature.unit,
        age: '2min',
      })),
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves(rooms) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves([humiditySensor]),
          getBySelector: stub().resolves(humiditySensor),
          setValue: stub().resolves(),
          getDeviceFeaturesAggregates: stub().resolves({ values: [] }),
          camera: { getLiveImagesInRoom: stub().resolves([]) },
        },
        event: { emit: fake() },
      },
      levenshtein: { distance: stub().returns(10) },
      toon: stub().returns('toonmockdata'),
    };

    const tools = await mcpHandler.getAllTools();
    const getStateTool = tools.find((tool) => tool.intent === 'device.get-state');

    const noSensorInRoom = await getStateTool.cb({ room: 'Cuisine', device_type: 'humidity-sensor' });
    expect(noSensorInRoom.content[0].text).to.eq(
      'device.get-state: no device of type "humidity-sensor" is configured in room "Cuisine". ' +
        'No measurement exists for this query, do not report any value.',
    );

    const noSensorAtAll = await getStateTool.cb({ room: undefined, device_type: 'co2-sensor' });
    expect(noSensorAtAll.content[0].text).to.eq(
      'device.get-state: no device of type "co2-sensor" is configured. ' +
        'No measurement exists for this query, do not report any value.',
    );

    // A room that does have the sensor still returns the regular payload.
    const withSensor = await getStateTool.cb({ room: 'Salon', device_type: 'humidity-sensor' });
    expect(withSensor.content[0].text).to.eq('toonmockdata');
  });

  it('should answer device.get-state when the model targets the house or shortens the device type', async () => {
    const rooms = [
      { id: 'room-1', name: 'Salon', selector: 'salon', house_id: 'house-1' },
      { id: 'room-2', name: 'Cuisine', selector: 'cuisine', house_id: 'house-1' },
    ];
    const houses = [{ id: 'house-1', name: 'Maison', selector: 'maison' }];

    const buildSensor = (suffix, roomSelector, roomName, value) => ({
      selector: `capteur-${suffix}`,
      name: `Capteur ${suffix}`,
      room: roomSelector ? { selector: roomSelector, name: roomName } : null,
      features: [
        {
          id: `feature-${suffix}`,
          selector: `capteur-${suffix}-temperature`,
          name: 'Température',
          category: 'temperature-sensor',
          type: 'decimal',
          unit: 'celsius',
          last_value: value,
        },
      ],
    });

    // One sensor per room, plus one that was never assigned to a room.
    const sensors = [
      buildSensor('salon', 'salon', 'Salon', 21),
      buildSensor('cuisine', 'cuisine', 'Cuisine', 23),
      buildSensor('garage', null, null, 17),
    ];

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().callsFake((feature) => ({ value: feature.last_value, unit: feature.unit, age: '2min' })),
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves(rooms) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves(houses) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves(sensors),
          getBySelector: stub().callsFake(async (selector) => sensors.find((s) => s.selector === selector)),
          setValue: stub().resolves(),
          getDeviceFeaturesAggregates: stub().resolves({ values: [] }),
          camera: { getLiveImagesInRoom: stub().resolves([]) },
        },
        event: { emit: fake() },
      },
      levenshtein: { distance: stub().returns(10) },
      toon: stub().callsFake((data) => JSON.stringify(data)),
    };

    const tools = await mcpHandler.getAllTools();
    const getStateTool = tools.find((tool) => tool.intent === 'device.get-state');

    // "Températures de la maison": the model targets the house, which is not a room,
    // and shortens the category. Both used to return "no sensor is configured".
    const wholeHome = await getStateTool.cb({ room: 'maison', device_type: 'temperature' });
    const wholeHomeStates = JSON.parse(wholeHome.content[0].text);
    expect(wholeHomeStates.map(({ room, value }) => ({ room, value }))).to.deep.equal([
      { room: 'Salon', value: 21 },
      { room: 'Cuisine', value: 23 },
      { room: 'No room', value: 17 },
    ]);
    expect(wholeHomeStates.every(({ category }) => category === 'temperature-sensor')).to.eq(true);

    // The shortened category alone resolves too.
    const shortType = await getStateTool.cb({ room: undefined, device_type: 'temperature' });
    expect(JSON.parse(shortType.content[0].text).length).to.eq(3);

    // A real room is still the narrow filter it used to be.
    const inRoom = await getStateTool.cb({ room: 'Salon', device_type: 'temperature' });
    expect(JSON.parse(inRoom.content[0].text).map(({ room }) => room)).to.deep.equal(['Salon']);

    // An unknown target is reported as such instead of claiming nothing is configured.
    const unknownRoom = await getStateTool.cb({ room: 'Véranda', device_type: 'temperature' });
    expect(unknownRoom.content[0].text).to.eq(
      'device.get-state: "Véranda" is not a room of this home, no state was read. ' +
        'Available rooms: Salon, Cuisine. ' +
        'Call this tool again with one of them, or without the room parameter to cover the whole home.',
    );

    // A category that does not exist in this home keeps the explicit empty answer.
    const unknownType = await getStateTool.cb({ room: 'maison', device_type: 'co2' });
    expect(unknownType.content[0].text).to.eq(
      'device.get-state: no device of type "co2" is configured in house "Maison". ' +
        'No measurement exists for this query, do not report any value.',
    );
  });

  it('should read the whole home when the model passes "No room" to device.get-state or device.get-history', async () => {
    const rooms = [
      { id: 'room-1', name: 'Salon', selector: 'salon', house_id: 'house-1' },
      { id: 'room-2', name: 'Chambre', selector: 'chambre', house_id: 'house-1' },
    ];

    const buildSensor = (suffix, roomSelector, roomName, category, value) => ({
      selector: `capteur-${suffix}`,
      name: `Capteur ${suffix}`,
      room: roomSelector ? { selector: roomSelector, name: roomName } : null,
      features: [
        {
          id: `feature-${suffix}`,
          selector: `capteur-${suffix}-${category}`,
          name: category,
          category,
          type: 'decimal',
          unit: category === 'humidity-sensor' ? 'percent' : 'celsius',
          last_value: value,
          keep_history: true,
        },
      ],
    });

    // Every humidity sensor is in a room: the only device that was never assigned to
    // a room is a temperature sensor.
    const sensors = [
      buildSensor('salon', 'salon', 'Salon', 'humidity-sensor', 52),
      buildSensor('chambre', 'chambre', 'Chambre', 'humidity-sensor', 48),
      buildSensor('garage', null, null, 'temperature-sensor', 17),
    ];

    const mcpHandler = {
      serviceId: 'test',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      formatValue: stub().callsFake((feature) => ({ value: feature.last_value, unit: feature.unit, age: '2min' })),
      findBySimilarity,
      gladys: {
        room: { getAll: stub().resolves(rooms) },
        user: { get: stub().resolves([]) },
        house: { get: stub().resolves([{ id: 'house-1', name: 'Maison', selector: 'maison' }]) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub().resolves({}) },
        device: {
          get: stub().resolves(sensors),
          getBySelector: stub().callsFake(async (selector) => sensors.find((s) => s.selector === selector)),
          setValue: stub().resolves(),
          getDeviceFeaturesAggregates: stub().resolves({ values: [] }),
          camera: { getLiveImagesInRoom: stub().resolves([]) },
        },
        event: { emit: fake() },
      },
      // "my room" is within the similarity distance of "no room" (2), like the real
      // Levenshtein distance; nothing else is close to a name of the home.
      levenshtein: { distance: stub().callsFake((a, b) => (a === 'no room' && b === 'my room' ? 2 : 10)) },
      toon: stub().callsFake((data) => JSON.stringify(data)),
    };

    const tools = await mcpHandler.getAllTools();
    const getStateTool = tools.find((tool) => tool.intent === 'device.get-state');
    const getHistoryTool = tools.find((tool) => tool.intent === 'device.get-history');

    // The read-only tools do not offer "No room" as a room any more.
    const apiTools = mcpToolsToChatApiFormat(tools);
    const roomParameterOf = (name) =>
      apiTools.find((tool) => tool.function.name === name).function.parameters.properties.room;
    expect(roomParameterOf('device_get_state').enum).to.deep.equal(['Salon', 'Chambre']);
    expect(roomParameterOf('device_get_history').enum).to.deep.equal(['Salon', 'Chambre']);
    // The camera and the control tools keep it, and say what it targets.
    expect(roomParameterOf('camera_get_image').enum).to.deep.equal(['Salon', 'Chambre', 'No room']);
    expect(roomParameterOf('camera_get_image').description).to.eq(
      'Room to get image from. "No room" only targets the devices that are not assigned to a room, never the whole home.',
    );
    expect(roomParameterOf('device_turn_on_off').enum).to.deep.equal(['Salon', 'Chambre', 'No room']);
    expect(roomParameterOf('device_turn_on_off').description).to.contain('"No room" only targets the devices');

    // "Quels taux d'humidité dans la maison ?": the call of the forum report, which used
    // to answer that no humidity sensor is configured in room "No room".
    const humidity = await getStateTool.cb({ device_type: 'humidity-sensor', room: 'No room' });
    expect(
      JSON.parse(humidity.content[0].text).map(({ room, device, value }) => ({ room, device, value })),
    ).to.deep.equal([
      { room: 'Salon', device: 'Capteur salon', value: 52 },
      { room: 'Chambre', device: 'Capteur chambre', value: 48 },
    ]);

    // Its selector reads the whole home too, and the device of no room is still part
    // of it, labelled "No room".
    const everything = await getStateTool.cb({ room: 'no-room' });
    expect(JSON.parse(everything.content[0].text).map(({ room, device }) => ({ room, device }))).to.deep.equal([
      { room: 'Salon', device: 'Capteur salon' },
      { room: 'Chambre', device: 'Capteur chambre' },
      { room: 'No room', device: 'Capteur garage' },
    ]);

    // Nothing of that type at home: the answer is about the whole home, not "No room".
    const noCo2 = await getStateTool.cb({ device_type: 'co2-sensor', room: 'No room' });
    expect(noCo2.content[0].text).to.eq(
      'device.get-state: no device of type "co2-sensor" is configured. ' +
        'No measurement exists for this query, do not report any value.',
    );

    // A name only close to "No room" names a room: it is neither widened to the whole
    // home nor narrowed to the devices of no room, the model is asked to retry.
    const myRoom = await getStateTool.cb({ device_type: 'humidity-sensor', room: 'my room' });
    expect(myRoom.content[0].text).to.eq(
      'device.get-state: "my room" is not a room of this home, no state was read. ' +
        'Available rooms: Salon, Chambre. ' +
        'Call this tool again with one of them, or without the room parameter to cover the whole home.',
    );

    // The history of the humidity of the home: the first humidity sensor of the home,
    // instead of "no device or feature found" among the devices of no room.
    const history = await getHistoryTool.cb({ room: 'No room', feature: 'humidity-sensor:decimal' });
    expect(mcpHandler.gladys.device.getDeviceFeaturesAggregates.firstCall.args[0]).to.eq(
      'capteur-salon-humidity-sensor',
    );
    expect(JSON.parse(history.content[0].text)).to.include({ room: 'Salon', device: 'Capteur salon' });

    mcpHandler.gladys.device.getDeviceFeaturesAggregates.resetHistory();

    // A device asked for by name and absent from the selection does not fall back to the
    // history of another device: the garage sensor has no humidity, and the bedroom sensor
    // is not in the living room.
    const garageHumidity = await getHistoryTool.cb({
      room: 'No room',
      device: 'Capteur garage',
      feature: 'humidity-sensor:decimal',
    });
    expect(garageHumidity.content[0].text).to.eq('device.get-history, no device or feature found');
    const bedroomInLivingRoom = await getHistoryTool.cb({ room: 'Salon', device: 'Capteur chambre' });
    expect(bedroomInLivingRoom.content[0].text).to.eq('device.get-history, no device or feature found');
    expect(mcpHandler.gladys.device.getDeviceFeaturesAggregates.callCount).to.eq(0);
  });

  describe('weather.get tool', () => {
    const houses = [
      { id: 'house-1', name: 'Maison', selector: 'maison', latitude: 48.8566, longitude: 2.3522 },
      { id: 'house-2', name: 'Chalet', selector: 'chalet', latitude: 45.9237, longitude: 6.8694 },
      { id: 'house-3', name: 'Bureau', selector: 'bureau', latitude: null, longitude: null },
    ];

    const pivotWeather = {
      temperature: 27.28,
      humidity: 58,
      datetime: '2026-08-12T12:00:00.000Z',
      units: 'metric',
      weather: 'clear',
      days: [{ datetime: '2026-08-13T00:00:00.000Z', weather: 'rain', temperature_min: 17, temperature_max: 24 }],
    };

    const buildMcpHandler = ({
      houseList = houses,
      weatherGet = stub().resolves(pivotWeather),
      getById = stub().resolves({ id: 'user-1', language: 'fr', distance_unit_preference: 'us' }),
      timezoneValue = 'Europe/Paris',
    } = {}) => ({
      serviceId: '7056e3d4-31cc-4d2a-bbdd-128cd49755e6',
      getAllTools,
      isSensorFeature,
      isSwitchableFeature,
      isLightControlFeature,
      isShutterFeature,
      isHistoryFeature,
      isBatteryFeature,
      isWritableSensorFeature,
      findBySimilarity,
      formatValue: stub().returns({ value: 1 }),
      toon: stub().callsFake((value) => JSON.stringify(value)),
      gladys: {
        room: { getAll: stub().resolves([{ id: 'room-1', name: 'Salon', selector: 'salon' }]) },
        user: { get: stub().resolves([]), getById },
        house: { get: stub().resolves(houseList) },
        calendar: { get: stub().resolves([]) },
        area: { get: stub().resolves([]) },
        scene: { get: stub().resolves([]), create: stub() },
        device: { get: stub().resolves([]) },
        weather: { get: weatherGet },
        variable: {
          getValue: stub().callsFake((name) => {
            if (name === SYSTEM_VARIABLE_NAMES.TIMEZONE) {
              return Promise.resolve(timezoneValue);
            }
            return Promise.resolve(null);
          }),
        },
        event: { emit: fake() },
      },
      levenshtein: { distance: stub().returns(10) },
    });

    it('should get the weather of the first house with coordinates, with the user preferences', async () => {
      const mcpHandler = buildMcpHandler();
      const tools = await mcpHandler.getAllTools('user-1');
      const weatherTool = tools.find((tool) => tool.intent === 'weather.get');

      expect(weatherTool.config.categories).to.deep.equal([
        AI_CHAT_TOOL_CATEGORIES.WEATHER,
        AI_CHAT_TOOL_CATEGORIES.OTHER,
      ]);
      // only the houses that have coordinates are proposed to the model
      const { parameters } = mcpToolsToChatApiFormat([weatherTool])[0].function;
      expect(parameters.properties.house.enum).to.deep.equal(['Maison', 'Chalet']);

      const result = await weatherTool.cb({});

      expect(mcpHandler.gladys.weather.get.firstCall.args[0]).to.deep.equal({
        latitude: 48.8566,
        longitude: 2.3522,
        language: 'fr',
        units: 'us',
      });
      const formatted = JSON.parse(result.content[0].text);
      expect(formatted.house).to.equal('Maison');
      expect(formatted.timezone).to.equal('Europe/Paris');
      expect(formatted.now.temperature).to.equal(27.3);
      expect(formatted.days[0].date).to.equal('2026-08-13');
      // weekday name in the language of the user, like the provider request
      expect(formatted.days[0].day_of_week).to.equal('jeudi');
    });

    it('should get the weather of the house asked by the model', async () => {
      const mcpHandler = buildMcpHandler();
      const tools = await mcpHandler.getAllTools('user-1');
      const weatherTool = tools.find((tool) => tool.intent === 'weather.get');

      await weatherTool.cb({ house: 'Chalet' });

      expect(mcpHandler.gladys.weather.get.firstCall.args[0]).to.deep.include({
        latitude: 45.9237,
        longitude: 6.8694,
      });
    });

    it('should refuse to guess a home when the requested one does not match', async () => {
      const mcpHandler = buildMcpHandler();
      const tools = await mcpHandler.getAllTools('user-1');
      const weatherTool = tools.find((tool) => tool.intent === 'weather.get');

      const result = await weatherTool.cb({ house: 'Villa inconnue' });

      expect(result.content[0].text).to.equal(
        'weather.get: no home found matching "Villa inconnue". Available homes: Maison, Chalet. ' +
          'Ask the user which one instead of reporting the weather of another home.',
      );
      expect(mcpHandler.gladys.weather.get.called).to.equal(false);
    });

    it('should answer for the only home when there is nothing to disambiguate', async () => {
      const mcpHandler = buildMcpHandler({ houseList: [houses[0], houses[2]] });
      const tools = await mcpHandler.getAllTools('user-1');
      const weatherTool = tools.find((tool) => tool.intent === 'weather.get');

      await weatherTool.cb({ house: 'Paris' });

      expect(mcpHandler.gladys.weather.get.firstCall.args[0]).to.deep.include({
        latitude: 48.8566,
        longitude: 2.3522,
      });
    });

    it('should default to metric, English and Europe/Paris without user or timezone', async () => {
      const mcpHandler = buildMcpHandler({ timezoneValue: null });
      const tools = await mcpHandler.getAllTools();
      const weatherTool = tools.find((tool) => tool.intent === 'weather.get');

      const result = await weatherTool.cb({});

      expect(mcpHandler.gladys.user.getById.called).to.equal(false);
      expect(mcpHandler.gladys.weather.get.firstCall.args[0]).to.deep.include({ language: 'en', units: 'metric' });
      expect(JSON.parse(result.content[0].text).timezone).to.equal('Europe/Paris');
    });

    it('should default the units and the language when the user has no preference', async () => {
      const mcpHandler = buildMcpHandler({ getById: stub().resolves({ id: 'user-1' }) });
      const tools = await mcpHandler.getAllTools('user-1');
      const weatherTool = tools.find((tool) => tool.intent === 'weather.get');

      await weatherTool.cb({});

      expect(mcpHandler.gladys.weather.get.firstCall.args[0]).to.deep.include({ language: 'en', units: 'metric' });
    });

    it('should keep answering when the user cannot be loaded', async () => {
      const mcpHandler = buildMcpHandler({ getById: stub().rejects(new Error('User not found')) });
      const tools = await mcpHandler.getAllTools('unknown-user');
      const weatherTool = tools.find((tool) => tool.intent === 'weather.get');

      await weatherTool.cb({});

      expect(mcpHandler.gladys.weather.get.firstCall.args[0]).to.deep.include({ language: 'en', units: 'metric' });
    });

    it('should report a provider failure instead of throwing', async () => {
      const mcpHandler = buildMcpHandler({
        weatherGet: stub().rejects(new Error('No weather provider is installed or configured.')),
      });
      const tools = await mcpHandler.getAllTools('user-1');
      const weatherTool = tools.find((tool) => tool.intent === 'weather.get');

      const result = await weatherTool.cb({});

      expect(result.content[0].text).to.equal(
        'weather.get: no weather available for Maison, the weather provider could not be reached. ' +
          'Tell the user, and do not give a forecast of your own.',
      );
      expect(mcpHandler.toon.called).to.equal(false);
    });

    it('should tell the model when no weather integration is configured', async () => {
      const mcpHandler = buildMcpHandler({
        weatherGet: stub().rejects(new ServiceNotConfiguredError('No weather provider is installed or configured.')),
      });
      const tools = await mcpHandler.getAllTools('user-1');
      const weatherTool = tools.find((tool) => tool.intent === 'weather.get');

      const result = await weatherTool.cb({});

      expect(result.content[0].text).to.equal(
        'weather.get: no weather available for Maison, no weather integration is installed or configured in Gladys. ' +
          'Tell the user, and do not give a forecast of your own.',
      );
    });

    it('should not expose weather.get without a house with coordinates', async () => {
      const mcpHandler = buildMcpHandler({ houseList: [houses[2]] });
      const tools = await mcpHandler.getAllTools('user-1');

      expect(tools.find((tool) => tool.intent === 'weather.get')).to.equal(undefined);
    });
  });
});

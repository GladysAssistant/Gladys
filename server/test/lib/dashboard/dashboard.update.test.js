const { expect, assert } = require('chai');
const {
  DASHBOARD_BOX_TYPE,
  DASHBOARD_BOX_MAX_ITEMS,
  DASHBOARD_TYPE,
  DASHBOARD_VISIBILITY,
} = require('../../../utils/constants');

const Dashboard = require('../../../lib/dashboard');

describe('dashboard.update', () => {
  const dashboard = new Dashboard();
  it('should update a dashoard', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      name: 'New name',
    });
    expect(updatedDashboard).to.have.property('name', 'New name');
    expect(updatedDashboard).to.have.property('selector', 'test-dashboard');
  });
  it('should update a public dashboard (not created by me)', async () => {
    const publicDashboard = await dashboard.create('7a137a56-069e-4996-8816-36558174b727', {
      name: 'My new public dashboard',
      selector: 'my-new-public-dashoard',
      type: DASHBOARD_TYPE.MAIN,
      visibility: DASHBOARD_VISIBILITY.PUBLIC,
      position: 0,
      boxes: [
        [
          {
            type: DASHBOARD_BOX_TYPE.USER_PRESENCE,
          },
        ],
      ],
    });
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', publicDashboard.selector, {
      name: 'New name',
    });
    expect(updatedDashboard).to.have.property('name', 'New name');
    expect(updatedDashboard).to.have.property('selector', publicDashboard.selector);
  });

  it('should save a weather box carrying a pinned provider', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        [
          {
            type: DASHBOARD_BOX_TYPE.WEATHER,
            house: 'test-house',
            provider: 'ext-meteo-france',
          },
        ],
        [
          {
            type: DASHBOARD_BOX_TYPE.WEATHER,
            house: 'test-house',
            // '' = automatic mode, what the select stores when unpinning
            provider: '',
          },
        ],
      ],
    });
    // legacy column-based boxes are normalized to a single section on save
    expect(updatedDashboard.boxes[0].columns[0][0]).to.have.property('provider', 'ext-meteo-france');
    expect(updatedDashboard.boxes[0].columns[1][0]).to.have.property('provider', '');
  });

  it('should save a camera box with its PTZ controls toggle', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [
            [
              {
                type: DASHBOARD_BOX_TYPE.CAMERA,
                camera: 'test-camera',
                camera_latency: 'low',
                camera_ptz_controls: false,
              },
            ],
          ],
        },
      ],
    });
    expect(updatedDashboard.boxes[0].columns[0][0]).to.have.property('camera_ptz_controls', false);
  });

  it('should save section-based boxes as-is', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [[{ type: DASHBOARD_BOX_TYPE.CLOCK }], []],
        },
        {
          columns: [[], [{ type: DASHBOARD_BOX_TYPE.USER_PRESENCE }], [], []],
        },
      ],
    });
    expect(updatedDashboard.boxes).to.have.lengthOf(2);
    expect(updatedDashboard.boxes[0].columns[0][0]).to.have.property('type', DASHBOARD_BOX_TYPE.CLOCK);
    expect(updatedDashboard.boxes[1].columns).to.have.lengthOf(4);
  });

  it('should save per-column widths and drop all-default ones', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [[{ type: DASHBOARD_BOX_TYPE.CLOCK }], []],
          widths: [2, 1],
        },
        {
          columns: [[], [{ type: DASHBOARD_BOX_TYPE.USER_PRESENCE }]],
          widths: [1, 1],
        },
      ],
    });
    expect(updatedDashboard.boxes[0].widths).to.deep.equal([2, 1]);
    // all-default widths are normalized away
    expect(updatedDashboard.boxes[1]).to.not.have.property('widths');
  });

  it('should save the phone order of a section', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [[{ type: DASHBOARD_BOX_TYPE.CLOCK }], [{ type: DASHBOARD_BOX_TYPE.USER_PRESENCE }]],
          mobile_order: 'rows',
        },
        {
          columns: [[]],
        },
      ],
    });
    expect(updatedDashboard.boxes[0]).to.have.property('mobile_order', 'rows');
    expect(updatedDashboard.boxes[1]).to.not.have.property('mobile_order');
  });

  it('should reject an unknown phone order', async () => {
    const promise = dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [[], []],
          mobile_order: 'diagonal',
        },
      ],
    });
    await assert.isRejected(promise);
  });

  it('should reject a width above the maximum weight', async () => {
    const promise = dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [[], []],
          widths: [3, 1],
        },
      ],
    });
    await assert.isRejected(promise);
  });

  it('should update the dashboard appearance', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      icon: 'home',
      width: 'full',
    });
    expect(updatedDashboard).to.have.property('icon', 'home');
    expect(updatedDashboard).to.have.property('width', 'full');
  });

  it('should reject an unknown dashboard width', async () => {
    const promise = dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      width: 'ultra-wide',
    });
    return assert.isRejected(promise);
  });

  it('should update the dashboard background scene', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      background_scene: 'dusk',
    });
    expect(updatedDashboard).to.have.property('background_scene', 'dusk');
  });

  it('should reject an unknown background scene', async () => {
    const promise = dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      background_scene: 'vaporwave',
    });
    return assert.isRejected(promise);
  });

  it('should save a section with 6 columns', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [{ columns: [[], [], [], [], [], []] }],
    });
    expect(updatedDashboard.boxes[0].columns).to.have.lengthOf(6);
  });

  it('should save a chips box', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [
            [
              {
                type: DASHBOARD_BOX_TYPE.CHIPS,
                chips: [
                  { chip_type: 'device-feature', device_feature: 'my-sensor', label: 'Garage' },
                  { chip_type: 'openings', house: 'my-house' },
                  { chip_type: 'alarm', house: 'my-house' },
                  {
                    chip_type: 'calendar-next-event',
                    calendars: ['trash-calendar'],
                    calendar_event_name_filter: 'poubelle',
                  },
                ],
              },
            ],
          ],
        },
      ],
    });
    expect(updatedDashboard.boxes[0].columns[0][0].chips).to.have.lengthOf(4);
  });

  it('should save a quick-actions box', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [
            [
              {
                type: DASHBOARD_BOX_TYPE.ACTIONS,
                name: 'Volets',
                actions: [
                  { action_type: 'scene', scene: 'good-night', label: 'Bonne nuit' },
                  { action_type: 'device-feature', device_feature: 'living-room-light' },
                  { action_type: 'device-feature', device_feature: 'shutters-state', value: -1, label: 'Fermer' },
                ],
              },
            ],
          ],
        },
      ],
    });
    expect(updatedDashboard.boxes[0].columns[0][0].actions).to.have.lengthOf(3);
  });

  it('should reject a quick action with an unknown action_type', async () => {
    const promise = dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [[{ type: DASHBOARD_BOX_TYPE.ACTIONS, actions: [{ action_type: 'webhook', scene: 'x' }] }]],
        },
      ],
    });
    return assert.isRejected(promise);
  });

  it('should save a house-view box with pins', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [
            [
              {
                type: DASHBOARD_BOX_TYPE.HOUSE_VIEW,
                image: 'gallery:house-solar',
                pins: [
                  { x_pct: 32.5, y_pct: 18, device_feature: 'solar-power', label: 'Solaire', icon: 'sun' },
                  { x_pct: 70, y_pct: 60, device_feature: 'house-power' },
                ],
              },
            ],
          ],
        },
      ],
    });
    expect(updatedDashboard.boxes[0].columns[0][0].pins).to.have.lengthOf(2);
  });

  it('should reject a house-view image outside gallery/asset references', async () => {
    const promise = dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [[{ type: DASHBOARD_BOX_TYPE.HOUSE_VIEW, image: 'https://evil.com/image.png' }]],
        },
      ],
    });
    return assert.isRejected(promise);
  });

  it('should save a house-view box with a night image', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [
            [
              {
                type: DASHBOARD_BOX_TYPE.HOUSE_VIEW,
                image: 'gallery:house-solar',
                image_night: 'asset:7a6b1e2c-3d4f-4a5b-8c9d-0e1f2a3b4c5d',
                night_mode: true,
                house: 'test-house',
              },
            ],
          ],
        },
      ],
    });
    expect(updatedDashboard.boxes[0].columns[0][0].image_night).to.equal('asset:7a6b1e2c-3d4f-4a5b-8c9d-0e1f2a3b4c5d');
    expect(updatedDashboard.boxes[0].columns[0][0].night_mode).to.equal(true);
  });

  it('should reject a house-view night image outside an uploaded asset', async () => {
    const promise = dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [
            [
              {
                type: DASHBOARD_BOX_TYPE.HOUSE_VIEW,
                image: 'gallery:house-solar',
                image_night: 'https://evil.com/x.png',
              },
            ],
          ],
        },
      ],
    });
    return assert.isRejected(promise);
  });

  it('should reject a gallery reference as a house-view night image', async () => {
    const promise = dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [
            [
              {
                type: DASHBOARD_BOX_TYPE.HOUSE_VIEW,
                image: 'gallery:house-solar',
                image_night: 'gallery:house-solar',
              },
            ],
          ],
        },
      ],
    });
    return assert.isRejected(promise);
  });

  it('should reject a house-view pin outside the image bounds', async () => {
    const promise = dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [
            [
              {
                type: DASHBOARD_BOX_TYPE.HOUSE_VIEW,
                image: 'gallery:house-solar',
                pins: [{ x_pct: 120, y_pct: 18, device_feature: 'solar-power' }],
              },
            ],
          ],
        },
      ],
    });
    return assert.isRejected(promise);
  });

  const houseViewBoxWithPins = (count) => ({
    boxes: [
      {
        columns: [
          [
            {
              type: DASHBOARD_BOX_TYPE.HOUSE_VIEW,
              image: 'gallery:house-solar',
              pins: Array.from({ length: count }, (_, index) => ({
                x_pct: index % 100,
                y_pct: 50,
                device_feature: `feature-${index}`,
              })),
            },
          ],
        ],
      },
    ],
  });

  it('should save a house-view box holding the maximum number of pins', async () => {
    expect(DASHBOARD_BOX_MAX_ITEMS.HOUSE_VIEW_PINS).to.equal(50);
    const updatedDashboard = await dashboard.update(
      '0cd30aef-9c4e-4a23-88e3-3547971296e5',
      'test-dashboard',
      houseViewBoxWithPins(DASHBOARD_BOX_MAX_ITEMS.HOUSE_VIEW_PINS),
    );
    expect(updatedDashboard.boxes[0].columns[0][0].pins).to.have.lengthOf(DASHBOARD_BOX_MAX_ITEMS.HOUSE_VIEW_PINS);
  });

  it('should reject a house-view box holding more pins than the maximum', async () => {
    const promise = dashboard.update(
      '0cd30aef-9c4e-4a23-88e3-3547971296e5',
      'test-dashboard',
      houseViewBoxWithPins(DASHBOARD_BOX_MAX_ITEMS.HOUSE_VIEW_PINS + 1),
    );
    return assert.isRejected(promise, '.pins" must contain less than or equal to 50 items');
  });

  const chipsBoxWithChips = (count) => ({
    boxes: [
      {
        columns: [
          [
            {
              type: DASHBOARD_BOX_TYPE.CHIPS,
              chips: Array.from({ length: count }, (_, index) => ({
                chip_type: 'device-feature',
                device_feature: `feature-${index}`,
              })),
            },
          ],
        ],
      },
    ],
  });

  it('should save a chips box holding the maximum number of chips', async () => {
    const updatedDashboard = await dashboard.update(
      '0cd30aef-9c4e-4a23-88e3-3547971296e5',
      'test-dashboard',
      chipsBoxWithChips(DASHBOARD_BOX_MAX_ITEMS.CHIPS),
    );
    expect(updatedDashboard.boxes[0].columns[0][0].chips).to.have.lengthOf(DASHBOARD_BOX_MAX_ITEMS.CHIPS);
  });

  it('should reject a chips box holding more chips than the maximum', async () => {
    const promise = dashboard.update(
      '0cd30aef-9c4e-4a23-88e3-3547971296e5',
      'test-dashboard',
      chipsBoxWithChips(DASHBOARD_BOX_MAX_ITEMS.CHIPS + 1),
    );
    return assert.isRejected(promise, '.chips" must contain less than or equal to 20 items');
  });

  const actionsBoxWithActions = (count) => ({
    boxes: [
      {
        columns: [
          [
            {
              type: DASHBOARD_BOX_TYPE.ACTIONS,
              actions: Array.from({ length: count }, (_, index) => ({
                action_type: 'scene',
                scene: `scene-${index}`,
              })),
            },
          ],
        ],
      },
    ],
  });

  it('should save an actions box holding the maximum number of actions', async () => {
    const updatedDashboard = await dashboard.update(
      '0cd30aef-9c4e-4a23-88e3-3547971296e5',
      'test-dashboard',
      actionsBoxWithActions(DASHBOARD_BOX_MAX_ITEMS.ACTIONS),
    );
    expect(updatedDashboard.boxes[0].columns[0][0].actions).to.have.lengthOf(DASHBOARD_BOX_MAX_ITEMS.ACTIONS);
  });

  it('should reject an actions box holding more actions than the maximum', async () => {
    const promise = dashboard.update(
      '0cd30aef-9c4e-4a23-88e3-3547971296e5',
      'test-dashboard',
      actionsBoxWithActions(DASHBOARD_BOX_MAX_ITEMS.ACTIONS + 1),
    );
    return assert.isRejected(promise, '.actions" must contain less than or equal to 20 items');
  });

  it('should save a scene box with status features', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [
            [
              {
                type: DASHBOARD_BOX_TYPE.SCENE,
                scenes: ['open-shutters'],
                scene_status_features: { 'open-shutters': 'shutter-position' },
              },
            ],
          ],
        },
      ],
    });
    expect(updatedDashboard.boxes[0].columns[0][0].scene_status_features).to.deep.equal({
      'open-shutters': 'shutter-position',
    });
  });

  it('should reject a chip with an unknown chip_type', async () => {
    const promise = dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [[{ type: DASHBOARD_BOX_TYPE.CHIPS, chips: [{ chip_type: 'invalid' }] }]],
        },
      ],
    });
    return assert.isRejected(promise);
  });

  it('should reject a section with more than 6 columns', async () => {
    const promise = dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        {
          columns: [[], [], [], [], [], [], []],
        },
      ],
    });
    return assert.isRejected(promise);
  });

  it('should reject a section without columns', async () => {
    const promise = dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [{ type: DASHBOARD_BOX_TYPE.CLOCK }],
    });
    return assert.isRejected(promise);
  });

  it('should save an energy consumption box carrying a billing period start day', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        [
          {
            type: DASHBOARD_BOX_TYPE.ENERGY_CONSUMPTION,
            device_features: ['test-device-feature'],
            period_start_day: 5,
          },
        ],
      ],
    });
    // legacy column-based boxes are normalized to a single section on save
    expect(updatedDashboard.boxes[0].columns[0][0]).to.have.property('period_start_day', 5);
  });

  it('should save an energy price box carrying a meter, or none for the main meter', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        [
          { type: DASHBOARD_BOX_TYPE.ENERGY_PRICE, electric_meter: 'linky', name: 'Electricity price' },
          { type: DASHBOARD_BOX_TYPE.ENERGY_PRICE, electric_meter: '' },
          { type: DASHBOARD_BOX_TYPE.ENERGY_PRICE },
        ],
      ],
    });
    expect(updatedDashboard.boxes[0].columns[0]).to.deep.equal([
      { type: DASHBOARD_BOX_TYPE.ENERGY_PRICE, electric_meter: 'linky', name: 'Electricity price' },
      { type: DASHBOARD_BOX_TYPE.ENERGY_PRICE, electric_meter: '' },
      { type: DASHBOARD_BOX_TYPE.ENERGY_PRICE },
    ]);
  });

  // a box saved before the meter targeting
  it('should save an energy price box carrying a contract selector', async () => {
    const updatedDashboard = await dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'test-dashboard', {
      boxes: [
        [
          {
            type: DASHBOARD_BOX_TYPE.ENERGY_PRICE,
            energy_contract: 'edf-tempo-9-kva',
            name: 'Electricity price',
          },
        ],
      ],
    });
    expect(updatedDashboard.boxes[0].columns[0][0]).to.deep.equal({
      type: DASHBOARD_BOX_TYPE.ENERGY_PRICE,
      energy_contract: 'edf-tempo-9-kva',
      name: 'Electricity price',
    });
  });

  it('should return not found', async () => {
    const promise = dashboard.update('0cd30aef-9c4e-4a23-88e3-3547971296e5', 'not-found-dashboard', {
      name: 'new name',
    });
    return assert.isRejected(promise, 'Dashboard not found');
  });
});

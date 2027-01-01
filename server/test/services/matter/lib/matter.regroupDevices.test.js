const EventEmitter = require('events');
const { expect } = require('chai');
const sinon = require('sinon').createSandbox();
const uuid = require('uuid');

const { fake, assert } = sinon;

const Device = require('../../../../lib/device');
const StateManager = require('../../../../lib/state');
const ServiceManager = require('../../../../lib/service');
const Job = require('../../../../lib/job');
const db = require('../../../../models');
const MatterHandler = require('../../../../services/matter/lib');
const { MATTER_REGROUP_ERRORS } = require('../../../../services/matter/utils/constants');
const { BadParameters, ConflictError, NotFoundError } = require('../../../../utils/coreErrors');
const { EVENTS } = require('../../../../utils/constants');

const SEEDED_SERVICE_ID = 'a810b8db-6d04-4697-bed3-c4b72c996279';
const SEEDED_ROOM_ID = '2398c689-8b47-43cc-ad32-e98d9be098b5';
const CURSOR = 'ENERGY_INDEX_LAST_PROCESSED';

const identityOf = ({ id, external_id: externalId }) => ({ id, external_id: externalId });

describe('Matter.regroupDevices', () => {
  let event;
  let deviceManager;
  let gladys;
  let matterHandler;
  let matterService;

  // An outlet of a metered power strip, added as a device of its own: its cumulative index and the
  // consumption derived from it
  const createOutlet = async (outlet, { meterId = null, nodeId = '1234', roomId = null, ...fields } = {}) => {
    const deviceId = uuid.v4();
    const indexId = uuid.v4();
    const feature = {
      category: 'energy-sensor',
      read_only: true,
      has_feedback: false,
      keep_history: true,
      min: 0,
      max: 1000000,
      unit: 'kilowatt-hour',
      device_id: deviceId,
    };
    await db.Device.create({
      id: deviceId,
      name: `Outlet ${outlet}`,
      selector: `outlet-${nodeId}-${outlet}`,
      external_id: `matter:${nodeId}:${outlet}`,
      service_id: matterService.id,
      room_id: roomId,
      ...fields,
    });
    await db.DeviceFeature.create({
      ...feature,
      id: indexId,
      name: `My index ${outlet}`,
      selector: `my-index-${nodeId}-${outlet}`,
      external_id: `matter:${nodeId}:${outlet}:145:energy`,
      type: 'index',
      energy_parent_id: meterId,
    });
    await db.DeviceFeature.create({
      ...feature,
      id: uuid.v4(),
      name: `My consumption ${outlet}`,
      selector: `my-consumption-${nodeId}-${outlet}`,
      external_id: `matter:${nodeId}:${outlet}:145:energy_consumption`,
      type: 'thirty-minutes-consumption',
      energy_parent_id: indexId,
    });
    const device = (
      await db.Device.findOne({
        where: { id: deviceId },
        include: [
          { model: db.DeviceFeature, as: 'features' },
          { model: db.DeviceParam, as: 'params' },
        ],
      })
    ).get({ plain: true });
    deviceManager.add(device);
    return { ...identityOf(device), selector: device.selector, indexId };
  };

  const createContract = (electricMeterDeviceId, fields) =>
    db.EnergyContract.create({
      name: 'Contract',
      selector: `contract-${uuid.v4()}`,
      valid_from: '2026-01-01',
      currency: 'EUR',
      timezone: 'Europe/Paris',
      tariff: {
        tariff_version: 1,
        components: [{ key: 'e', kind: 'consumption', rules: [], fallback: { price: 0.2 } }],
      },
      electric_meter_device_id: electricMeterDeviceId,
      ...fields,
    });

  const getEnergyParent = async (id) => (await db.DeviceFeature.findByPk(id)).energy_parent_id;

  const countStates = async (featureId) => {
    const [{ count }] = await db.duckDbReadConnectionAllAsync(
      'SELECT COUNT(*) AS count FROM t_device_feature_state WHERE device_feature_id = CAST(? AS UUID)',
      featureId,
    );
    return Number(count);
  };

  // everything a regroup writes, to check that a refused one writes nothing
  const readAll = async () => ({
    devices: await db.Device.findAll({ order: ['id'], raw: true }),
    features: await db.DeviceFeature.findAll({ order: ['id'], raw: true }),
    params: await db.DeviceParam.findAll({ order: ['id'], raw: true }),
    contracts: await db.EnergyContract.findAll({ order: ['id'], raw: true }),
  });

  const expectRefused = async (promise, ErrorClass, message) => {
    let error = null;
    try {
      await promise;
    } catch (e) {
      error = e;
    }
    expect(error).to.be.instanceOf(ErrorClass);
    expect(error.message).to.contain(message);
  };

  beforeEach(async () => {
    event = new EventEmitter();
    const stateManager = new StateManager(event);
    const serviceManager = new ServiceManager({}, stateManager);
    deviceManager = new Device(event, {}, stateManager, serviceManager, {}, {}, new Job(event));
    sinon.spy(deviceManager, 'notify');
    matterService = await db.Service.create({
      name: 'matter',
      selector: `matter-regroup-${uuid.v4()}`,
      version: '1.0.0',
    });
    gladys = { device: deviceManager, stateManager, job: { wrapper: fake.returns(null) } };
    matterHandler = new MatterHandler(gladys, {}, {}, matterService.id);
  });

  afterEach(() => {
    sinon.restore();
  });

  it('should move the features with their history, selectors and settings, and delete nothing else', async () => {
    const outlet1 = await createOutlet(1);
    const outlet2 = await createOutlet(2, { roomId: SEEDED_ROOM_ID });
    await db.DeviceFeature.update({ keep_history: false }, { where: { selector: 'my-consumption-1234-2' } });
    await db.duckDbBatchInsertState(outlet2.indexId, [
      { value: 1, created_at: new Date('2026-12-01T00:00:00Z') },
      { value: 2, created_at: new Date('2026-12-02T00:00:00Z') },
    ]);
    const cursor = `${CURSOR}_${outlet2.indexId}`;
    await db.DeviceParam.bulkCreate(
      [
        { name: cursor, value: '2026-12-02T00:00:00.000Z' },
        // shared by the indexes of a device: it says nothing of the ones of the device kept
        { name: CURSOR, value: '2026-11-01T00:00:00.000Z' },
        { name: 'UNIQUE_ID', value: 'strip' },
      ].map((param) => ({ ...param, id: uuid.v4(), selector: uuid.v4(), device_id: outlet2.id })),
    );

    const device = await matterHandler.regroupDevices(identityOf(outlet1), [identityOf(outlet2)]);

    expect(device).to.include({ id: outlet1.id, name: 'Outlet 1', external_id: 'matter:1234:1' });
    // like a migration, it only takes the room of the other device when it has none
    expect(device.room_id).to.equal(SEEDED_ROOM_ID);
    expect(
      device.features.map((feature) => [feature.selector, feature.name, feature.keep_history]),
    ).to.have.deep.members([
      ['my-index-1234-1', 'My index 1', true],
      ['my-consumption-1234-1', 'My consumption 1', true],
      ['my-index-1234-2', 'My index 2', true],
      ['my-consumption-1234-2', 'My consumption 2', false],
    ]);
    expect(device.features.find((feature) => feature.selector === 'my-index-1234-2').id).to.equal(outlet2.indexId);
    // the history is still read under the same selector
    const states = await deviceManager.getDeviceFeatureStates(
      'my-index-1234-2',
      new Date('2026-11-01T00:00:00Z'),
      new Date('2026-12-31T00:00:00Z'),
    );
    expect(states.map((state) => state.value)).to.deep.equal([1, 2]);
    expect(device.params.map((param) => param.name)).to.deep.equal([cursor]);
    expect(await db.Device.findByPk(outlet2.id)).to.equal(null);

    // in memory too, the feature is the one of the device kept
    const { stateManager } = gladys;
    expect(stateManager.get('device', outlet2.selector)).to.equal(null);
    expect(stateManager.get('deviceById', outlet2.id)).to.equal(null);
    expect(stateManager.get('deviceByExternalId', outlet2.external_id)).to.equal(null);
    expect(stateManager.get('deviceFeature', 'my-index-1234-2')).to.have.property('device_id', outlet1.id);
    expect(stateManager.get('deviceFeatureByExternalId', 'matter:1234:2:145:energy')).to.have.property(
      'device_id',
      outlet1.id,
    );
    expect(stateManager.get('device', outlet1.selector).features).to.have.lengthOf(4);

    assert.calledTwice(deviceManager.notify);
    expect(deviceManager.notify.firstCall.args[0]).to.deep.include({ id: outlet2.id, features: [] });
    expect(deviceManager.notify.firstCall.args[1]).to.equal(EVENTS.DEVICE.DELETE);
    assert.calledWithExactly(deviceManager.notify.secondCall, device, EVENTS.DEVICE.UPDATE);
  });

  it('should keep the room of the device kept', async () => {
    const outlet1 = await createOutlet(1, { roomId: SEEDED_ROOM_ID });
    const outlet2 = await createOutlet(2);
    const device = await matterHandler.regroupDevices(identityOf(outlet1), [identityOf(outlet2)]);
    expect(device.room_id).to.equal(SEEDED_ROOM_ID);
  });

  it('should let the regrouped device be saved again under its re-paired node', async () => {
    const outlet1 = await createOutlet(1);
    const outlet2 = await createOutlet(2);
    await db.duckDbBatchInsertState(outlet2.indexId, [{ value: 1, created_at: new Date() }]);
    const device = await matterHandler.regroupDevices(identityOf(outlet1), [identityOf(outlet2)]);
    const saved = await deviceManager.create({
      ...device,
      external_id: 'matter:5678:1',
      features: device.features.map((feature) => ({
        ...feature,
        external_id: feature.external_id.replace('matter:1234:', 'matter:5678:'),
      })),
    });
    const index2 = saved.features.find((feature) => feature.external_id === 'matter:5678:2:145:energy');
    expect(index2).to.include({ id: outlet2.indexId, selector: 'my-index-1234-2' });
    expect(await countStates(outlet2.indexId)).to.equal(1);
  });

  describe('energy hierarchy', () => {
    let mainMeter;

    beforeEach(async () => {
      mainMeter = await createOutlet(1, { nodeId: '9' });
      await createContract(mainMeter.id);
    });

    it('should hang the features of the other devices under what these devices hang under', async () => {
      const outlet2 = await createOutlet(2, { meterId: mainMeter.indexId });
      // the device kept is under one which is regrouped into it
      const outlet1 = await createOutlet(1, { meterId: outlet2.indexId });
      const outlet3 = await createOutlet(3, { meterId: outlet1.indexId });
      const device = await matterHandler.regroupDevices(identityOf(outlet1), [outlet2, outlet3].map(identityOf));
      const parents = Object.fromEntries(device.features.map((f) => [f.selector, f.energy_parent_id]));
      expect(parents).to.deep.equal({
        'my-index-1234-1': mainMeter.indexId,
        'my-index-1234-2': mainMeter.indexId,
        'my-index-1234-3': mainMeter.indexId,
        // the links inside each former device do not change
        'my-consumption-1234-1': outlet1.indexId,
        'my-consumption-1234-2': outlet2.indexId,
        'my-consumption-1234-3': outlet3.indexId,
      });
    });

    it('should leave without a meter a feature whose parent has none', async () => {
      const outlet1 = await createOutlet(1, { meterId: mainMeter.indexId });
      const outlet2 = await createOutlet(2);
      const outlet3 = await createOutlet(3, { meterId: outlet2.indexId });
      await matterHandler.regroupDevices(identityOf(outlet1), [outlet2, outlet3].map(identityOf));
      expect(await getEnergyParent(outlet1.indexId)).to.equal(mainMeter.indexId);
      expect(await getEnergyParent(outlet2.indexId)).to.equal(null);
      expect(await getEnergyParent(outlet3.indexId)).to.equal(null);
    });

    it('should cut a cycle between the devices', async () => {
      const outlet1 = await createOutlet(1);
      const outlet2 = await createOutlet(2, { meterId: outlet1.indexId });
      await db.DeviceFeature.update({ energy_parent_id: outlet2.indexId }, { where: { id: outlet1.indexId } });
      await matterHandler.regroupDevices(identityOf(outlet1), [identityOf(outlet2)]);
      expect(await getEnergyParent(outlet1.indexId)).to.equal(null);
      expect(await getEnergyParent(outlet2.indexId)).to.equal(null);
    });

    it('should keep the contract and the devices of a regrouped electric meter', async () => {
      const outlet1 = await createOutlet(1, { meterId: mainMeter.indexId });
      const outlet2 = await createOutlet(2);
      const contract = await createContract(outlet2.id);
      const price = await db.EnergyPrice.create({
        selector: 'matter-regroup-price',
        start_date: '2024-01-01',
        contract: 'base',
        price_type: 'consumption',
        price: 2000,
        currency: 'EUR',
        electric_meter_device_id: outlet2.id,
      });
      const plug = await createOutlet(1, { nodeId: '77', meterId: outlet2.indexId });

      await matterHandler.regroupDevices(identityOf(outlet1), [identityOf(outlet2)]);

      expect((await db.EnergyContract.findByPk(contract.id)).electric_meter_device_id).to.equal(outlet1.id);
      expect((await db.EnergyPrice.findByPk(price.id)).electric_meter_device_id).to.equal(outlet1.id);
      // the plug still hangs under the same feature
      expect(await getEnergyParent(plug.indexId)).to.equal(outlet2.indexId);
      // an electric meter is a root
      expect(await getEnergyParent(outlet1.indexId)).to.equal(null);
    });

    it('should regroup two meters whose contracts do not overlap', async () => {
      const outlet1 = await createOutlet(1);
      const outlet2 = await createOutlet(2);
      await createContract(outlet1.id, { valid_from: '2025-01-01', valid_to: '2025-12-31' });
      await createContract(outlet2.id);
      await createContract(outlet2.id, { valid_from: '2025-01-01', direction: 'production' });
      await matterHandler.regroupDevices(identityOf(outlet1), [identityOf(outlet2)]);
      expect(await db.EnergyContract.count({ where: { electric_meter_device_id: outlet1.id } })).to.equal(3);
    });

    [
      ['open-ended', {}, {}],
      ['ending', { valid_to: '2026-06-30' }, { valid_from: '2026-06-30', valid_to: '2026-12-31' }],
    ].forEach(([name, contract1, contract2]) => {
      it(`should refuse two meters whose ${name} contracts overlap`, async () => {
        const outlet1 = await createOutlet(1);
        const outlet2 = await createOutlet(2);
        await createContract(outlet1.id, contract1);
        await createContract(outlet2.id, contract2);
        const before = await readAll();
        await expectRefused(
          matterHandler.regroupDevices(identityOf(outlet1), [identityOf(outlet2)]),
          ConflictError,
          MATTER_REGROUP_ERRORS.CONTRACTS_OVERLAP,
        );
        expect(await readAll()).to.deep.equal(before);
      });
    });
  });

  describe('refused', () => {
    let outlet1;
    let outlet2;
    let before;

    beforeEach(async () => {
      outlet1 = await createOutlet(1);
      outlet2 = await createOutlet(2);
      before = await readAll();
    });

    afterEach(async () => {
      // nothing written, nothing forgotten
      expect(await readAll()).to.deep.equal(before);
      expect(gladys.stateManager.get('device', outlet2.selector)).to.have.property('id', outlet2.id);
      assert.notCalled(deviceManager.notify);
    });

    it('should refuse a device regrouped into itself', async () => {
      await expectRefused(
        matterHandler.regroupDevices(identityOf(outlet1), [identityOf(outlet1)]),
        BadParameters,
        'regrouped twice',
      );
    });

    it('should refuse a device which does not exist anymore', async () => {
      await expectRefused(
        matterHandler.regroupDevices(identityOf(outlet1), [{ id: uuid.v4(), external_id: 'matter:1234:3' }]),
        NotFoundError,
        MATTER_REGROUP_ERRORS.DEVICES_CHANGED,
      );
    });

    it('should refuse a device re-paired since the user confirmed', async () => {
      await db.Device.update({ external_id: 'matter:5678:2' }, { where: { id: outlet2.id } });
      before = await readAll();
      await expectRefused(
        matterHandler.regroupDevices(identityOf(outlet1), [identityOf(outlet2)]),
        ConflictError,
        MATTER_REGROUP_ERRORS.DEVICES_CHANGED,
      );
    });

    it('should refuse a device of another service', async () => {
      await db.Device.update({ service_id: SEEDED_SERVICE_ID }, { where: { id: outlet2.id } });
      before = await readAll();
      await expectRefused(
        matterHandler.regroupDevices(identityOf(outlet1), [identityOf(outlet2)]),
        BadParameters,
        'outlet-1234-2 is not a Matter device',
      );
    });

    it('should refuse a device being deleted in the background', async () => {
      deviceManager.devicesBeingDestroyed.set(outlet2.id, { selector: outlet2.selector });
      await expectRefused(
        matterHandler.regroupDevices(identityOf(outlet1), [identityOf(outlet2)]),
        ConflictError,
        MATTER_REGROUP_ERRORS.DEVICE_BUSY,
      );
    });

    it('should refuse a device being migrated', async () => {
      deviceManager.migrationsInProgress.add(outlet1.selector);
      await expectRefused(
        matterHandler.regroupDevices(identityOf(outlet1), [identityOf(outlet2)]),
        ConflictError,
        MATTER_REGROUP_ERRORS.DEVICE_BUSY,
      );
    });

    it('should refuse two devices of the same endpoint, on the former node and on the new one', async () => {
      const outlet2Again = await createOutlet(2, { nodeId: '5678' });
      before = await readAll();
      await expectRefused(
        matterHandler.regroupDevices(identityOf(outlet1), [outlet2, outlet2Again].map(identityOf)),
        ConflictError,
        MATTER_REGROUP_ERRORS.DUPLICATE_FEATURES,
      );
    });

    it('should undo everything when a write fails', async () => {
      const destroy = sinon.stub(db.Device, 'destroy').rejects(new Error('disk full'));
      await expectRefused(matterHandler.regroupDevices(identityOf(outlet1), [identityOf(outlet2)]), Error, 'disk full');
      destroy.restore();
    });
  });
});

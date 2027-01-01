const Promise = require('bluebird');

const db = require('../../../models');
const logger = require('../../../utils/logger');
const { BadParameters, ConflictError, NotFoundError } = require('../../../utils/coreErrors');
const { EVENTS } = require('../../../utils/constants');
const { getStandardDeviceIncludes } = require('../../../utils/deviceQueryIncludes');
const { enforceEnergyHierarchy } = require('../../../utils/enforceEnergyHierarchy');
const { isEnergyCursorParam } = require('../../energy-monitoring/utils/constants');
const { MATTER_REGROUP_ERRORS } = require('../utils/constants');
const { parseMatterExternalId } = require('../utils/getMatterAvailability');

/**
 * @description Refuse a regroup which would leave two features for the same endpoint and cluster on
 * the device kept: a device paired again, then added a second time next to the former one.
 * @param {Array<object>} features - The features of all the devices.
 * @example
 * assertNoDuplicateFeature([{ external_id: 'matter:1:2:1029' }, { external_id: 'matter:5:2:1029' }]); // throws
 */
function assertNoDuplicateFeature(features) {
  // what follows the node id: the path of the endpoint, the cluster and the suffix
  const paths = new Set(features.map((feature) => parseMatterExternalId(feature.external_id).devicePath));
  if (paths.size < features.length) {
    throw new ConflictError(MATTER_REGROUP_ERRORS.DUPLICATE_FEATURES);
  }
}

/**
 * @description Refuse a regroup which would leave two energy contracts of the same direction on the
 * device kept at the same date (docs/specs/energy-contracts.md, section 4). The contracts of one
 * device never overlap.
 * @param {Array<object>} contracts - The contracts of all the devices.
 * @example
 * assertNoContractOverlap([{ direction: 'consumption', valid_from: '2026-01-01', valid_to: null }]);
 */
function assertNoContractOverlap(contracts) {
  const overlap = contracts.some((contract, index) =>
    contracts
      .slice(index + 1)
      .some(
        (other) =>
          other.direction === contract.direction &&
          (contract.valid_to === null || other.valid_from <= contract.valid_to) &&
          (other.valid_to === null || contract.valid_from <= other.valid_to),
      ),
  );
  if (overlap) {
    throw new ConflictError(MATTER_REGROUP_ERRORS.CONTRACTS_OVERLAP);
  }
}

/**
 * @description Read the devices of a regroup and check they are still the ones the user confirmed:
 * a device re-paired since then keeps its id and its selector, not its external_id.
 * @param {object} deviceManager - The device manager.
 * @param {string} serviceId - The id of the Matter service.
 * @param {Array<object>} identities - The devices, as { id, external_id }.
 * @param {object} transaction - The transaction of the regroup.
 * @returns {Promise<Array<object>>} The devices, in the same order.
 * @example
 * await readDevices(gladys.device, serviceId, [{ id, external_id: 'matter:1:1' }], transaction);
 */
async function readDevices(deviceManager, serviceId, identities, transaction) {
  return Promise.mapSeries(identities, async (identity) => {
    const row = await db.Device.findOne({
      where: { id: identity.id },
      include: getStandardDeviceIncludes(),
      transaction,
    });
    if (row === null) {
      throw new NotFoundError(MATTER_REGROUP_ERRORS.DEVICES_CHANGED);
    }
    const device = row.get({ plain: true });
    if (device.service_id !== serviceId) {
      throw new BadParameters(`${device.selector} is not a Matter device`);
    }
    if (device.external_id !== identity.external_id) {
      throw new ConflictError(MATTER_REGROUP_ERRORS.DEVICES_CHANGED);
    }
    // its history is being purged, or moved to another device
    if (deviceManager.devicesBeingDestroyed.has(device.id) || deviceManager.migrationsInProgress.has(device.selector)) {
      throw new ConflictError(MATTER_REGROUP_ERRORS.DEVICE_BUSY);
    }
    return device;
  });
}

/**
 * @description The energy parent of a feature once its device is regrouped. A link between two of the
 * devices would become a link inside one device, which the core takes for a derived one and the user
 * can no longer change (docs/specs/energy-hierarchy.md, section B): the feature hangs under what the
 * other device hangs under, so that its root meter stays the same.
 * @param {object} feature - The feature, with the device it had before the regroup.
 * @param {Map<string, object>} featuresById - The features of all the devices, by id.
 * @returns {string|null} The id of the parent, or null for a root.
 * @example
 * getEnergyParentAfterRegroup(outlet3Index, featuresById); // the main meter, not the index of outlet 2
 */
function getEnergyParentAfterRegroup(feature, featuresById) {
  const parent = featuresById.get(feature.energy_parent_id);
  // no parent, a parent on a device which is not regrouped, or a derived link
  if (!parent || parent.device_id === feature.device_id) {
    return feature.energy_parent_id;
  }
  const visitedIds = new Set();
  let parentId = feature.energy_parent_id;
  while (featuresById.has(parentId)) {
    if (visitedIds.has(parentId)) {
      return null;
    }
    visitedIds.add(parentId);
    parentId = featuresById.get(parentId).energy_parent_id;
  }
  return parentId;
}

/**
 * @description Regroup the Gladys devices added before, one per endpoint, into the device of their
 * product (docs/names-and-nodes.md, A.4). Nothing is deleted but the devices left empty: their
 * features move to the device kept, with their id, so their history, their selector (scenes and
 * dashboards) and their settings follow. All or nothing: one transaction, which first checks the
 * devices are still the ones the user confirmed.
 * @param {object} deviceToKeep - The device kept, as { id, external_id }.
 * @param {Array<object>} devicesToRegroup - The devices to regroup into it, as { id, external_id }.
 * @returns {Promise<object>} The device kept, with all the features.
 * @example
 * await matter.regroupDevices({ id, external_id: 'matter:1:1' }, [{ id: otherId, external_id: 'matter:1:2' }]);
 */
async function regroupDevices(deviceToKeep, devicesToRegroup) {
  const identities = [deviceToKeep, ...devicesToRegroup];
  if (new Set(identities.map(({ id }) => id)).size < identities.length) {
    throw new BadParameters('A device can not be regrouped twice, nor into itself');
  }

  let emptiedDevices = [];
  // IMMEDIATE, and every query through the transaction, like device.create
  await db.sequelize.transaction({ type: db.sequelize.Sequelize.Transaction.TYPES.IMMEDIATE }, async (transaction) => {
    const devices = await readDevices(this.gladys.device, this.serviceId, identities, transaction);
    const [keptDevice, ...otherDevices] = devices;
    emptiedDevices = otherDevices;
    const deviceIds = devices.map((device) => device.id);
    const emptiedDeviceIds = emptiedDevices.map((device) => device.id);
    const features = devices.flatMap((device) => device.features);
    const contracts = await db.EnergyContract.findAll({
      where: { electric_meter_device_id: deviceIds },
      raw: true,
      transaction,
    });
    assertNoDuplicateFeature(features);
    assertNoContractOverlap(contracts);

    await db.DeviceFeature.update(
      { device_id: keptDevice.id },
      { where: { device_id: emptiedDeviceIds }, transaction },
    );

    // the cursors of the energy jobs follow the feature they are named after
    const cursorIds = emptiedDevices.flatMap((device) =>
      device.params
        .filter(
          (param) =>
            isEnergyCursorParam(param.name) && device.features.some((feature) => param.name.endsWith(`_${feature.id}`)),
        )
        .map((param) => param.id),
    );
    await db.DeviceParam.update({ device_id: keptDevice.id }, { where: { id: cursorIds }, transaction });

    // the contracts of a meter would be deleted, or detached, with its device
    const contractsOfEmptiedDevices = { where: { electric_meter_device_id: emptiedDeviceIds }, transaction };
    await db.EnergyContract.update({ electric_meter_device_id: keptDevice.id }, contractsOfEmptiedDevices);
    await db.EnergyPrice.update({ electric_meter_device_id: keptDevice.id }, contractsOfEmptiedDevices);

    const deviceWithRoom = devices.find((device) => device.room_id);
    if (deviceWithRoom && !keptDevice.room_id) {
      await db.Device.update({ room_id: deviceWithRoom.room_id }, { where: { id: keptDevice.id }, transaction });
    }

    const featuresById = new Map(features.map((feature) => [feature.id, feature]));
    const regroupedFeatures = features.map((feature) => ({
      ...feature,
      device_id: keptDevice.id,
      energy_parent_id: getEnergyParentAfterRegroup(feature, featuresById),
    }));
    await Promise.mapSeries(regroupedFeatures, async (feature) => {
      if (feature.energy_parent_id !== featuresById.get(feature.id).energy_parent_id) {
        await db.DeviceFeature.update(
          { energy_parent_id: feature.energy_parent_id },
          { where: { id: feature.id }, transaction },
        );
      }
    });
    // the device kept may have become an electric meter, which is always a root
    await enforceEnergyHierarchy(keptDevice.id, regroupedFeatures, { transaction });

    await db.Device.destroy({ where: { id: emptiedDeviceIds }, transaction });
  });

  // The devices left empty leave the memory, not their features: they are now the ones of the device
  // kept, under the same selectors
  emptiedDevices.forEach((device) => {
    this.gladys.stateManager.deleteState('device', device.selector);
    this.gladys.stateManager.deleteState('deviceByExternalId', device.external_id);
    this.gladys.stateManager.deleteState('deviceById', device.id);
  });
  const regroupedRow = await db.Device.findOne({
    where: { id: deviceToKeep.id },
    include: getStandardDeviceIncludes(),
  });
  const regroupedDevice = regroupedRow.get({ plain: true });
  this.gladys.device.add(regroupedDevice);

  await Promise.each(emptiedDevices, (device) =>
    this.gladys.device.notify({ ...device, features: [] }, EVENTS.DEVICE.DELETE),
  );
  await this.gladys.device.notify(regroupedDevice, EVENTS.DEVICE.UPDATE);
  logger.info(
    `Matter: ${emptiedDevices.map((device) => device.selector).join(', ')} regrouped into ${regroupedDevice.selector}`,
  );
  return regroupedDevice;
}

module.exports = { regroupDevices };

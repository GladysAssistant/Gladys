const { Op } = require('sequelize');
const Sequelize = require('sequelize');
const db = require('../../models');
const { isNumeric } = require('../../utils/device');
const { NotFoundError } = require('../../utils/coreErrors');
const { SYSTEM_VARIABLE_NAMES, DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } = require('../../utils/constants');
const { getStandardDeviceIncludes } = require('../../utils/deviceQueryIncludes');
const { removeAccentsString } = require('../../utils/accents');

const DEFAULT_OPTIONS = {
  skip: 0,
  order_dir: 'ASC',
  order_by: 'name',
};

const DEFAULT_DEVICE_STATE_NUMBER_OF_HOURS_BEFORE_STATE_IS_OUTDATED = 48;

/**
 * @description Get list of device.
 * @param {object} [options] - Options of the query.
 * @returns {Promise<Array>} Resolve with list of devices.
 * @example
 * const devices = await gladys.device.get({
 *  take: 20,
 *  skip: 0
 * });
 */
async function get(options) {
  const optionsWithDefault = { ...DEFAULT_OPTIONS, ...options };

  const queryParams = {
    include: getStandardDeviceIncludes(),
    offset: optionsWithDefault.skip,
    order: [[optionsWithDefault.order_by, optionsWithDefault.order_dir]],
  };

  // search by device feature category
  if (optionsWithDefault.device_feature_category) {
    queryParams.include[0].where = {
      category: optionsWithDefault.device_feature_category,
    };
  }

  // search by device feature categories
  if (optionsWithDefault.device_feature_categories) {
    queryParams.include[0].where = {
      category: {
        [Op.in]: optionsWithDefault.device_feature_categories,
      },
    };
  }

  // search by device feature selectors
  if (optionsWithDefault.device_feature_selectors) {
    queryParams.include[0].where = {
      [Op.or]: optionsWithDefault.device_feature_selectors.split(',').map((selector) => ({
        selector,
      })),
    };
  }

  // search by device feature type
  if (optionsWithDefault.device_feature_type) {
    const condition = {
      type: optionsWithDefault.device_feature_type,
    };
    queryParams.include[0].where = queryParams.include[0].where
      ? Sequelize.and(queryParams.include[0].where, condition)
      : condition;
  }

  // take is not a default
  if (optionsWithDefault.take !== undefined) {
    queryParams.limit = optionsWithDefault.take;
  }

  // the service is resolved before the search, which then only reads the devices of this service
  let service = null;
  if (optionsWithDefault.service) {
    service = await this.serviceManager.getLocalServiceByName(optionsWithDefault.service);
    if (!service) {
      throw new NotFoundError('SERVICE_NOT_FOUND');
    }
  }

  // The search compares the name and the external_id without regard to case or accents
  // ("entree" finds "Capteur P entrée", "eclairage" finds "Éclairage salon"), with the helper of
  // the scene search. The texts are compared here, not in SQL: SQLite's lower() only knows ASCII
  // letters, and each accented letter folded in SQL nests one more REPLACE(), up to the depth
  // limit of its parser. The devices found are then read like the others.
  if (optionsWithDefault.search) {
    // a query string parameter repeated in the URL (?search=a&search=b) comes as an array:
    // String() searches it as "a,b", as before
    const search = removeAccentsString(String(optionsWithDefault.search).toLowerCase());
    const matchesSearch = (text) => removeAccentsString(text.toLowerCase()).includes(search);
    // the devices tab of an integration searches on each keystroke: only its devices are read
    const devicesToSearch = await db.Device.findAll({
      attributes: ['id', 'name', 'external_id'],
      where: service ? { service_id: service.id } : {},
      raw: true,
    });
    queryParams.where = {
      id: {
        [Op.in]: devicesToSearch
          .filter((deviceToSearch) => matchesSearch(deviceToSearch.name) || matchesSearch(deviceToSearch.external_id))
          .map((deviceToSearch) => deviceToSearch.id),
      },
    };
  }

  if (service) {
    const condition = {
      service_id: service.id,
    };
    queryParams.where = queryParams.where ? Sequelize.and(queryParams.where, condition) : condition;
  }

  if (optionsWithDefault.model) {
    const condition = {
      model: optionsWithDefault.model,
    };
    queryParams.where = queryParams.where ? Sequelize.and(queryParams.where, condition) : condition;
  }

  // A device state is not valid forever, we need to determine when a value is "outdated"
  // The default is 48 hours, but it can be changed with this setting
  let numberOfHoursBeforeStateIsOutdated = await this.variable.getValue(
    SYSTEM_VARIABLE_NAMES.DEVICE_STATE_NUMBER_OF_HOURS_BEFORE_STATE_IS_OUTDATED,
  );
  if (!numberOfHoursBeforeStateIsOutdated) {
    numberOfHoursBeforeStateIsOutdated = DEFAULT_DEVICE_STATE_NUMBER_OF_HOURS_BEFORE_STATE_IS_OUTDATED;
  } else {
    numberOfHoursBeforeStateIsOutdated = parseInt(numberOfHoursBeforeStateIsOutdated, 10);
  }

  const devices = await db.Device.findAll(queryParams);

  const devicesPlain = devices.map((device) => {
    const rawDevice = device.get({ plain: true });
    // We fill the "last_value_is_too_old" attribute for each feature
    rawDevice.features.forEach((feature) => {
      let lastValueInTimestamp = new Date(feature.last_value_changed).getTime();
      if (!isNumeric(lastValueInTimestamp)) {
        lastValueInTimestamp = 0;
      }
      const tooOldTimestamp = Date.now() - numberOfHoursBeforeStateIsOutdated * 60 * 60 * 1000;
      const lastValueIsToOld = lastValueInTimestamp < tooOldTimestamp;
      feature.last_value_is_too_old = lastValueIsToOld;
      // The camera image (up to 150 kB of base64) is served by /api/v1/camera/:selector/image:
      // returning it in the device lists would bloat them and break device saves (413).
      if (feature.category === DEVICE_FEATURE_CATEGORIES.CAMERA && feature.type === DEVICE_FEATURE_TYPES.CAMERA.IMAGE) {
        feature.last_value_string = null;
      }
    });
    return rawDevice;
  });

  return devicesPlain;
}

module.exports = {
  get,
};

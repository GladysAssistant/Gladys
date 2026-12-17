const Promise = require('bluebird');
const db = require('../../models');
const { ALARM_MODES, EVENTS, WEBSOCKET_MESSAGE_TYPES } = require('../../utils/constants');
const { NotFoundError, ConflictError } = require('../../utils/coreErrors');
const logger = require('../../utils/logger');

/**
 * @public
 * @description Partial arm house Alarm.
 * @param {object} selector - Selector of the house.
 * @returns {Promise} Resolve with house object.
 * @example
 * const mainHouse = await gladys.house.arm('main-house');
 */
async function partialArm(selector) {
  const house = await db.House.findOne({
    where: {
      selector,
    },
  });

  if (house === null) {
    throw new NotFoundError('House not found');
  }

  if (house.alarm_mode === ALARM_MODES.PARTIALLY_ARMED) {
    throw new ConflictError('House is already partially armed');
  }

  // While a house is arming, its alarm mode is still "disarmed" in DB and the
  // checks above pass. If partial arm went through now, the pending arming
  // timeout would later flip the house to "armed" and override the partial
  // arm the user just chose.
  if (this.armingHouseTimeout.has(selector)) {
    throw new ConflictError('House is already arming');
  }

  // Update database
  await house.update({ alarm_mode: ALARM_MODES.PARTIALLY_ARMED });
  const alarmCodeIsDefined = !(house.alarm_code === null || house.alarm_code === '' || house.alarm_code === undefined);

  if (alarmCodeIsDefined) {
    logger.info('House alarm code is set, locking tablets');
    // Lock all tablets in this house
    await this.session.setTabletModeLocked(house.id);
  } else {
    logger.info('House alarm code is not set, skipping setTabletModeLocked');
  }
  // Check scene triggers
  this.event.emit(EVENTS.TRIGGERS.CHECK, {
    type: EVENTS.ALARM.PARTIAL_ARM,
    house: selector,
  });
  // Emit websocket event to update UI
  this.event.emit(EVENTS.WEBSOCKET.SEND_ALL, {
    type: WEBSOCKET_MESSAGE_TYPES.ALARM.PARTIALLY_ARMED,
    payload: {
      house: selector,
    },
  });
  return house.get({ plain: true });
}

module.exports = {
  partialArm,
};

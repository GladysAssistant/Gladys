const logger = require('../../utils/logger');
const { EVENTS, SYSTEM_VARIABLE_NAMES, USER_ROLE, WEBSOCKET_MESSAGE_TYPES } = require('../../utils/constants');

const FALLBACK_LANGUAGE = 'en';

/**
 * @description Get the message of an intent in the language of an admin, in
 * English when the brain has no answers in that language (the brain answers
 * exist in en / fr / es, the interface has more languages).
 * @param {object} brain - The brain instance.
 * @param {string} language - The language of the admin.
 * @param {string} intent - The brain intent.
 * @returns {string} The message.
 * @example
 * getReply(gateway.brain, 'de', 'gateway.payment-required');
 */
function getReply(brain, language, intent) {
  try {
    return brain.getReply(language, intent);
  } catch (e) {
    logger.debug(`No "${intent}" answer in language ${language}, falling back to English`);
    return brain.getReply(FALLBACK_LANGUAGE, intent);
  }
}

/**
 * @description Tell the admins of this instance that the subscription state changed.
 * Best effort: a missing user/message/brain module (or a failure there) must not
 * prevent the lock itself.
 * @param {object} gateway - The gateway instance.
 * @param {string} intent - The brain intent to send.
 * @example
 * notifyAdmins(this, 'gateway.payment-required');
 */
async function notifyAdmins(gateway, intent) {
  try {
    const admins = await gateway.user.getByRole(USER_ROLE.ADMIN);
    await Promise.all(
      admins.map(async (admin) => {
        const text = getReply(gateway.brain, admin.language, intent);
        await gateway.message.sendSystemMessage(admin.selector, text, null, { messageType: 'notification' });
      }),
    );
  } catch (e) {
    logger.warn(`Gateway: unable to notify admins of the subscription status change (${intent})`);
    logger.warn(e);
  }
}

/**
 * @description One transition of the subscription state: persist it, tell the
 * front and the admins. Runs alone (see setSubscriptionActive).
 * @param {object} gateway - The gateway instance.
 * @param {boolean} active - The new state.
 * @param {number} generation - The link generation the transition was asked for.
 * @returns {Promise} Resolve when the transition is done.
 * @example
 * await transition(this, false, 0);
 */
async function transition(gateway, active, generation) {
  if (generation !== gateway.subscriptionLinkGeneration) {
    logger.debug('Gateway: subscription transition dropped, the Gladys Plus account was unlinked meanwhile.');
    return;
  }
  if (gateway.subscriptionActive === active) {
    return;
  }
  const paymentRequiredSince = active ? null : new Date().toISOString();
  if (active) {
    logger.info('Gateway: Gladys Plus subscription is active again, Gladys Plus features are back on.');
    await gateway.variable.destroy(SYSTEM_VARIABLE_NAMES.GLADYS_GATEWAY_PAYMENT_REQUIRED_SINCE);
  } else {
    logger.warn(
      'Gateway: Gladys Plus answered "payment required". Backups, Enedis sync and AI features are paused until the subscription is paid.',
    );
    await gateway.variable.setValue(SYSTEM_VARIABLE_NAMES.GLADYS_GATEWAY_PAYMENT_REQUIRED_SINCE, paymentRequiredSince);
  }
  // in-memory state changes only once the new state is persisted, so that
  // what the instance does and what it saved never disagree
  gateway.subscriptionActive = active;
  gateway.subscriptionPaymentRequiredSince = paymentRequiredSince;
  const payload = {
    subscription_active: active,
    payment_required_since: paymentRequiredSince,
  };
  gateway.event.emit(EVENTS.GATEWAY.SUBSCRIPTION_STATUS_CHANGED, payload);
  gateway.event.emit(EVENTS.WEBSOCKET.SEND_ALL, {
    type: WEBSOCKET_MESSAGE_TYPES.GATEWAY.SUBSCRIPTION_STATUS_CHANGED,
    payload,
  });
  await notifyAdmins(gateway, active ? 'gateway.subscription-active' : 'gateway.payment-required');
}

/**
 * @description Switch the local Gladys Plus subscription state.
 *
 * When Gladys Plus answers "payment required", every plan-gated feature (backups,
 * Enedis sync, AI, voice) is switched off locally, so that the instance stops
 * calling the server for nothing, and the admins are told right away that their
 * subscription needs attention. Nothing else is touched: the instance stays
 * linked, its keys and backup key are kept, and the first successful plan-gated
 * call (daily backup check, manual re-check from the settings) turns everything
 * back on without any action on the instance.
 *
 * Transitions run one at a time: a 402 and a success landing at the same
 * moment (Enedis and a backup, say) cannot interleave their persistence and
 * leave the saved lock and the announced state out of step.
 * A transition asked for a previous link (the account was unlinked while the
 * call was in flight) is dropped: it must not re-lock the instance for the
 * next account.
 * @param {boolean} active - True when the subscription is active again, false when payment is required.
 * @param {number} [generation] - The link generation captured when the call to Gladys Plus was made.
 * @returns {Promise} Resolve when the new state is saved.
 * @example
 * await gateway.setSubscriptionActive(false);
 */
async function setSubscriptionActive(active, generation = this.subscriptionLinkGeneration) {
  const previous = this.subscriptionTransition || Promise.resolve();
  const current = previous.catch(() => null).then(() => transition(this, active, generation));
  this.subscriptionTransition = current;
  return current;
}

module.exports = {
  setSubscriptionActive,
};

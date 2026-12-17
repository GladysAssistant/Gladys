const Promise = require('bluebird');

const logger = require('../../utils/logger');
const { SYSTEM_VARIABLE_NAMES, USER_ROLE } = require('../../utils/constants');

const FALLBACK_LANGUAGE = 'en';

/**
 * @description Get the message of an intent in the language of an admin, in
 * English when the brain has no answers in that language (the brain answers
 * exist in en / fr / es, the interface has more languages).
 * @param {object} brain - The brain instance.
 * @param {string} language - The language of the admin.
 * @param {string} intent - The brain intent.
 * @param {object} context - The context of the message.
 * @returns {string} The message.
 * @example
 * getReply(this.brain, 'de', 'gladys-upgraded.success', context);
 */
function getReply(brain, language, intent, context) {
  try {
    return brain.getReply(language, intent, context);
  } catch (e) {
    logger.debug(`No "${intent}" answer in language ${language}, falling back to English`);
    return brain.getReply(FALLBACK_LANGUAGE, intent, context);
  }
}

/**
 * @description Check if Gladys just upgraded.
 * @param {object} gateway - The gateway instance.
 * @param {number} waitTimeBetweenMessages - The time to wait between messages.
 * @example
 * await checkIfGladysUpgraded();
 */
async function checkIfGladysUpgraded(gateway, waitTimeBetweenMessages = 300) {
  try {
    const previousGladysVersion = await this.variable.getValue(SYSTEM_VARIABLE_NAMES.GLADYS_VERSION);
    if (this.gladysVersion && previousGladysVersion !== this.gladysVersion) {
      logger.info(`Gladys just upgraded from ${previousGladysVersion} to ${this.gladysVersion}`);

      // Send notifications to all admins
      const admins = await this.user.getByRole(USER_ROLE.ADMIN);
      await Promise.each(admins, async (admin) => {
        const message = getReply(this.brain, admin.language, 'gladys-upgraded.success', {
          previousGladysVersion,
          gladysVersion: this.gladysVersion,
        });
        try {
          await this.message.sendSystemMessage(admin.selector, message, null, { messageType: 'notification' });
        } catch (e) {
          logger.error(e);
        }
        await Promise.delay(waitTimeBetweenMessages);
        const gladysVersionInfos = await gateway.getLatestGladysVersion();
        // null when this instance is not an official release image: no release note to send
        if (gladysVersionInfos && gladysVersionInfos.name === this.gladysVersion) {
          try {
            // If the user is french && there is a french release note link
            if (admin.language === 'fr' && gladysVersionInfos.fr_release_note_link) {
              // Send the release note to the user
              await this.message.sendSystemMessage(admin.selector, gladysVersionInfos.fr_release_note_link, null, {
                messageType: 'notification',
              });
            } else if (gladysVersionInfos.default_release_note_link) {
              // If there is no release note in french / or the user is not french, send the default one (english)

              await this.message.sendSystemMessage(admin.selector, gladysVersionInfos.default_release_note_link, null, {
                messageType: 'notification',
              });
            }
          } catch (e) {
            logger.error(e);
          }
        }
      });

      await this.variable.setValue(SYSTEM_VARIABLE_NAMES.GLADYS_VERSION, this.gladysVersion);
    }
  } catch (e) {
    logger.error(e);
  }
}

module.exports = {
  checkIfGladysUpgraded,
};

const db = require('../../models');
const { SYSTEM_VARIABLE_NAMES } = require('../../utils/constants');

/**
 * @description Return the instance to the Gladys Plus default when the selected AI
 * provider is this integration: no dangling selector in the variable. No read first:
 * a single conditional DELETE on this selector, so a selection of another provider is
 * never cleared, even one written while this cleanup runs.
 * @param {object} service - The external integration service.
 * @returns {Promise} Resolve when the variable does not hold this integration anymore.
 * @example
 * await gladys.externalIntegration.clearAiProviderSelection(service);
 */
async function clearAiProviderSelection(service) {
  await db.Variable.destroy({
    where: { name: SYSTEM_VARIABLE_NAMES.AI_PROVIDER, value: service.selector, service_id: null, user_id: null },
  });
}

module.exports = {
  clearAiProviderSelection,
};

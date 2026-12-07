const { NotFoundError, ServiceNotConfiguredError } = require('../../../utils/coreErrors');

/**
 * @description Finds a node commissioned by Gladys, the way the node list does: from the controller,
 * not from the nodes already handled (a node waiting for its turn at start-up, or handled before the
 * controller restarted, is not in nodesMap, or is there with the node of the former controller).
 * @param {bigint} nodeId - The node ID.
 * @returns {Promise<object>} { nodeDetail, node }: the commissioned node detail and its PairedNode.
 * @example
 * const { node } = await matterHandler.getCommissionedNode(1234n);
 */
async function getCommissionedNode(nodeId) {
  if (!this.commissioningController) {
    throw new ServiceNotConfiguredError('Matter is not started');
  }
  const nodeDetail = this.commissioningController
    .getCommissionedNodesDetails()
    .find((detail) => detail.nodeId.toString() === nodeId.toString());
  if (!nodeDetail) {
    throw new NotFoundError(`Matter node ${nodeId} not found`);
  }
  const node = await this.commissioningController.getNode(nodeDetail.nodeId);
  return { nodeDetail, node };
}

module.exports = {
  getCommissionedNode,
};

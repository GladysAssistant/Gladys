const Promise = require('bluebird');
// eslint-disable-next-line import/no-unresolved
const { Identify } = require('@matter/main/clusters');

const logger = require('../../../utils/logger');
const { BadParameters, NotFoundError } = require('../../../utils/coreErrors');
const { MATTER_IDENTIFY_DURATION_SECONDS } = require('../utils/constants');
const { ensureNodeConnected } = require('../utils/ensureNodeConnected');
const { isDevicePathUnder } = require('../utils/getMatterAvailability');

/**
 * @description The endpoints of a node which can identify themselves, with their path (the same
 * paths as the devices of the node: "1", "1:child_endpoint:3").
 * @param {Array} devices - The endpoints to look into.
 * @param {string} parentPath - The path of their parent, empty for the endpoints of the node.
 * @returns {Array<object>} [{ devicePath, clusterClient }].
 * @example
 * getIdentifyTargets(node.getDevices(), '');
 */
function getIdentifyTargets(devices, parentPath) {
  return devices.reduce((targets, device) => {
    const devicePath = parentPath ? `${parentPath}:${device.number}` : `${device.number}`;
    const clusterClient = device.getClusterClientById(Identify.Complete.id);
    const childTargets = getIdentifyTargets(device.getChildEndpoints() || [], `${devicePath}:child_endpoint`);
    return [...targets, ...(clusterClient ? [{ devicePath, clusterClient }] : []), ...childTargets];
  }, []);
}

/**
 * @description Makes a node show itself (blink, beep), so that the user finds which appliance it is.
 * On a bridge, the bridged devices the bridge can not reach are skipped, and one that does not
 * answer does not stop the others.
 * @param {bigint} nodeId - The node ID.
 * @param {object} [options] - Options.
 * @param {number} [options.seconds] - How long the node identifies itself.
 * @returns {Promise<object>} { identified_endpoints }, the number of endpoints which answered.
 * @example
 * await matterHandler.identifyNode(1234n);
 */
async function identifyNode(nodeId, { seconds = MATTER_IDENTIFY_DURATION_SECONDS } = {}) {
  const node = this.nodesMap.get(nodeId);
  if (!node) {
    throw new NotFoundError(`Matter node ${nodeId} not found`);
  }
  const allTargets = getIdentifyTargets(node.getDevices(), '');
  if (allTargets.length === 0) {
    throw new BadParameters(`Matter node ${nodeId} can not identify itself`);
  }
  // the bridge may report a device unreachable while the node connects: checked before and after
  const getReachableTargets = () => {
    const unreachableDevicePaths = Array.from(this.unreachableDevicePaths.get(nodeId.toString()) || []);
    const targets = allTargets.filter(
      ({ devicePath }) => !unreachableDevicePaths.some((bridgedPath) => isDevicePathUnder(devicePath, bridgedPath)),
    );
    if (targets.length === 0) {
      throw new Error(`Matter: Node ${nodeId} can not reach any of its devices which identify themselves`);
    }
    return targets;
  };
  getReachableTargets();
  const isConnected = await ensureNodeConnected(node, { nodeId });
  if (!isConnected) {
    throw new Error(`Matter: Node ${nodeId} is unreachable, it can not identify itself`);
  }
  const targets = getReachableTargets();
  logger.info(`Matter: Node ${nodeId} identifies itself for ${seconds} seconds`);
  const answers = await Promise.map(targets, async ({ devicePath, clusterClient }) => {
    try {
      await clusterClient.identify({ identifyTime: seconds });
      return true;
    } catch (e) {
      logger.warn(`Matter: Endpoint ${devicePath} of node ${nodeId} could not identify itself: ${e}`);
      return false;
    }
  });
  const identifiedEndpoints = answers.filter(Boolean).length;
  if (identifiedEndpoints === 0) {
    throw new Error(`Matter: Node ${nodeId} could not identify itself`);
  }
  return { identified_endpoints: identifiedEndpoints };
}

module.exports = {
  identifyNode,
};

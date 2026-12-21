const Promise = require('bluebird');
// eslint-disable-next-line import/no-unresolved
const { BridgedDeviceBasicInformation } = require('@matter/main/clusters');

const logger = require('../../../utils/logger');
const { convertToGladysDevice } = require('../utils/convertToGladysDevice');
const { ensureNodeConnected } = require('../utils/ensureNodeConnected');
const { getEndpointRole, isAggregatorEndpoint } = require('../utils/endpointRoleMapping');
const { firstFilledLabel } = require('../utils/matterNodeInformation');
const { buildProductDevice } = require('../utils/buildProductDevice');

const BRIDGED_INFORMATION_ATTRIBUTES = [
  'vendorName',
  'nodeLabel',
  'productLabel',
  'productName',
  'uniqueId',
  'serialNumber',
];

/**
 * @description Follows whether the bridge can reach a bridged device (BridgedDeviceBasicInformation.reachable).
 * @param {object} matterHandler - The Matter handler.
 * @param {bigint} nodeId - The node ID of the bridge.
 * @param {string} devicePath - The path of the bridged device.
 * @param {object} clusterClient - The BridgedDeviceBasicInformation cluster client of the bridged device.
 * @example
 * await watchReachability(matterHandler, nodeId, '1:child_endpoint:3', clusterClient);
 */
async function watchReachability(matterHandler, nodeId, devicePath, clusterClient) {
  if (!Object.prototype.hasOwnProperty.call(clusterClient.attributes, 'reachable')) {
    return;
  }
  try {
    const reachable = await clusterClient.attributes.reachable.get();
    matterHandler.setDeviceReachability(nodeId, devicePath, reachable);
  } catch (e) {
    logger.debug(`Matter: Unable to read the reachability of ${devicePath} on node ${nodeId}: ${e}`);
  }
  // the listener survives the refreshes: matter.js keeps the same cluster client object
  if (!matterHandler.stateChangeListeners.has(clusterClient)) {
    matterHandler.stateChangeListeners.add(clusterClient);
    clusterClient.addReachableAttributeListener((reachable) => {
      matterHandler.setDeviceReachability(nodeId, devicePath, reachable);
    });
  }
}

/**
 * @description Whether an endpoint is a product of its own (docs/names-and-nodes.md, A.4): a bridged
 * device, or a child of the aggregator of a bridge, even when the bridge does not describe it. Told
 * by the endpoint as matter.js describes it, without reading anything from the node.
 * @param {object} device - The Matter endpoint.
 * @param {boolean} parentIsAggregator - Whether the parent endpoint is the aggregator of a bridge.
 * @returns {boolean} True when the endpoint is a product of its own.
 * @example
 * isProductOfItsOwn(endpoint, false);
 */
function isProductOfItsOwn(device, parentIsAggregator) {
  return parentIsAggregator || Boolean(device.getClusterClientById(BridgedDeviceBasicInformation.Complete.id));
}

/**
 * @description Handles the endpoints of a parent one after the other. When one of them fails, the
 * ones after it are not read: the product of the parent is no longer complete, unless each of them
 * is a product of its own. The error goes up.
 * @param {Array} endpoints - The Matter endpoints.
 * @param {object} product - The product of their parent (the node at the top of the node).
 * @param {boolean} parentIsAggregator - Whether their parent is the aggregator of a bridge.
 * @param {Function} handleEndpoint - Handles one endpoint (and its children).
 * @returns {Promise} Resolve once every endpoint is handled.
 * @example
 * await handleEndpoints(node.getDevices(), nodeProduct, false, (endpoint) => handleDevice(...));
 */
async function handleEndpoints(endpoints, product, parentIsAggregator, handleEndpoint) {
  await Promise.each(endpoints, async (endpoint, index) => {
    try {
      await handleEndpoint(endpoint);
    } catch (e) {
      if (endpoints.slice(index + 1).some((notRead) => !isProductOfItsOwn(notRead, parentIsAggregator))) {
        product.complete = false;
      }
      throw e;
    }
  });
}

/**
 * @description Handles an endpoint and its children: each endpoint with features is converted and
 * followed on its own, then added to the product it belongs to (docs/names-and-nodes.md, A.4).
 * @param {object} context - The node being handled: { matterHandler, nodeId, products }, products
 * listing the products with features, in the order of their first endpoint with features.
 * @param {object} device - The Matter endpoint.
 * @param {object} deviceBasicInformation - The information of the product above the endpoint.
 * @param {string} devicePath - The path of the parent endpoint (empty at the top of the node).
 * @param {object} product - The product of the parent endpoint: { path, naming, endpoints, complete }.
 * A product is complete while every endpoint of it read so far could be read.
 * @param {boolean} parentIsAggregator - Whether the parent endpoint is the aggregator of a bridge.
 * @example
 * await handleDevice(context, device, nodeInformations, '', nodeProduct, false);
 */
const handleDevice = async (context, device, deviceBasicInformation, devicePath, product, parentIsAggregator) => {
  const { matterHandler, nodeId, products } = context;
  // Create a completely new object for child informations
  const childInformations = {
    vendorName: deviceBasicInformation.vendorName,
    nodeLabel: deviceBasicInformation.nodeLabel,
    productLabel: deviceBasicInformation.productLabel,
    productName: deviceBasicInformation.productName,
    uniqueId: deviceBasicInformation.uniqueId,
    serialNumber: deviceBasicInformation.serialNumber,
    // the product the endpoint belongs to: the node, or the bridged device above it (naming)
    namingProduct: deviceBasicInformation.namingProduct,
    namingGroup: deviceBasicInformation.namingGroup,
  };

  let newDevicePath = devicePath;

  // If there is already a parent path, it means we are in a child endpoints
  // And we need to append the parent endpoint
  if (devicePath) {
    newDevicePath = `${devicePath}:${device.number}`;
  } else {
    newDevicePath = `${device.number}`;
  }

  // A bridged device is a product of its own, with its own endpoints: a bridge stays a bridge of
  // several devices. Known before anything is read, so that a failure is put on the right product.
  const endpointProduct = isProductOfItsOwn(device, parentIsAggregator)
    ? { path: newDevicePath, naming: null, endpoints: [], complete: true }
    : product;

  try {
    // If we have this cluster, it means we are in a bridge device
    const bridgedDeviceBasicInformationClusterClient = device.getClusterClientById(
      BridgedDeviceBasicInformation.Complete.id,
    );

    // We get all attributes for this child endpoint
    if (bridgedDeviceBasicInformationClusterClient) {
      const bridgedInformations = {};
      await Promise.each(BRIDGED_INFORMATION_ATTRIBUTES, async (attributeName) => {
        if (
          Object.prototype.hasOwnProperty.call(bridgedDeviceBasicInformationClusterClient.attributes, attributeName)
        ) {
          bridgedInformations[attributeName] = await bridgedDeviceBasicInformationClusterClient.attributes[
            attributeName
          ].get();
          childInformations[attributeName] = bridgedInformations[attributeName];
        }
      });
      const bridgedProduct = firstFilledLabel([
        bridgedInformations.nodeLabel,
        bridgedInformations.productLabel,
        bridgedInformations.productName,
      ]);
      // a bridged device without any label of its own is named after the bridge, within the bridge
      if (bridgedProduct) {
        childInformations.namingProduct = bridgedProduct;
        childInformations.namingGroup = newDevicePath;
      }
      const bridgedDevicesOfNode = matterHandler.bridgedDevices.get(nodeId.toString()) || new Map();
      bridgedDevicesOfNode.set(newDevicePath, bridgedProduct || `${device.number}`);
      matterHandler.bridgedDevices.set(nodeId.toString(), bridgedDevicesOfNode);
      await watchReachability(matterHandler, nodeId, newDevicePath, bridgedDeviceBasicInformationClusterClient);
    }

    if (endpointProduct !== product) {
      endpointProduct.naming = { product: childInformations.namingProduct, group: childInformations.namingGroup };
    }

    const gladysDevice = await convertToGladysDevice(
      matterHandler.serviceId,
      nodeId,
      device,
      childInformations,
      newDevicePath,
    );

    // Only the endpoints with features Gladys can handle make the device of their product: a
    // product without any is not added, to avoid bloating Gladys
    if (gladysDevice.features.length > 0) {
      await matterHandler.listenToStateChange(nodeId, newDevicePath, device);
      if (endpointProduct.endpoints.length === 0) {
        products.push(endpointProduct);
      }
      endpointProduct.endpoints.push({ devicePath: newDevicePath, gladysDevice, role: getEndpointRole(device) });
    }
  } catch (e) {
    // the features of this endpoint are not known: its product can not be published
    endpointProduct.complete = false;
    throw e;
  }

  const childEndpoints = device.getChildEndpoints();
  if (childEndpoints && childEndpoints.length > 0) {
    const isAggregator = isAggregatorEndpoint(device);
    await handleEndpoints(childEndpoints, endpointProduct, isAggregator, (childDevice) =>
      handleDevice(
        context,
        childDevice,
        childInformations,
        `${newDevicePath}:child_endpoint`,
        endpointProduct,
        isAggregator,
      ),
    );
  }
};

/**
 * @description What names a device among the devices of its product: its role, or without one the
 * category of its first feature, which the front shows in place of the role.
 * @param {object} device - The Gladys device, with matter_naming { role }.
 * @returns {string} The key.
 * @example
 * getNamingKey(device); // 'outlet'
 */
function getNamingKey(device) {
  return device.matter_naming.role || `category:${device.features[0].category}`;
}

/**
 * @description Completes the naming hints of the devices of a node: how many devices share their
 * product, and their rank among the ones sharing the same role (or, without a role, the same
 * category of first feature). The front builds the readable name from them, in the language of the
 * user ("Plug – Outlet 2").
 * @param {Array} devices - The Gladys devices of one node, with matter_naming { product, role, group }.
 * @example
 * completeNamingHints(devices);
 */
function completeNamingHints(devices) {
  const groups = new Map();
  devices.forEach((device) => {
    const groupDevices = groups.get(device.matter_naming.group) || [];
    groupDevices.push(device);
    groups.set(device.matter_naming.group, groupDevices);
  });
  groups.forEach((groupDevices) => {
    groupDevices.forEach((device) => {
      const sameRole = groupDevices.filter((other) => getNamingKey(other) === getNamingKey(device));
      const { product, role } = device.matter_naming;
      device.matter_naming = {
        product,
        role,
        index: sameRole.indexOf(device) + 1,
        count: sameRole.length,
        alone: groupDevices.length === 1,
      };
    });
  });
}

/**
 * @description Handle a Matter node.
 * @param {object} nodeDetail - The Matter node detail.
 * @example
 * await handleNode(nodeDetail);
 */
async function handleNode(nodeDetail) {
  logger.debug(`Matter: Handling node ${nodeDetail.nodeId}`);
  if (!nodeDetail.deviceData) {
    logger.warn(`Matter: Node ${nodeDetail.nodeId} has no device data`);
    return;
  }
  const node = await this.commissioningController.getNode(nodeDetail.nodeId);
  // follow its connection before connecting it, so that the status shown is the one of matter.js
  this.watchNode(nodeDetail.nodeId, node);
  const isConnected = await ensureNodeConnected(node, { nodeId: nodeDetail.nodeId });
  if (!isConnected) {
    logger.warn(`Matter: Node ${nodeDetail.nodeId} is unreachable, device discovery will continue without live state`);
  }
  this.nodesMap.set(nodeDetail.nodeId, node);
  const { basicInformation } = nodeDetail.deviceData;
  const nodeInformations = {
    ...basicInformation,
    namingProduct: firstFilledLabel([
      basicInformation.nodeLabel,
      basicInformation.productLabel,
      basicInformation.productName,
      basicInformation.vendorName,
    ]),
    namingGroup: '',
  };
  // the products of this node only: several nodes are handled at the same time (refreshDevices)
  const nodeProduct = {
    path: null,
    naming: { product: nodeInformations.namingProduct, group: nodeInformations.namingGroup },
    endpoints: [],
    complete: true,
  };
  const context = { matterHandler: this, nodeId: nodeDetail.nodeId, products: [] };
  let nodeDevices = [];
  try {
    await handleEndpoints(node.getDevices(), nodeProduct, false, (device) => {
      logger.debug(`Matter: Handling device ${device.number}`);
      return handleDevice(context, device, nodeInformations, '', nodeProduct, false);
    });
  } finally {
    // one Gladys device per product (docs/names-and-nodes.md, A.4). An endpoint which fails (a
    // bridged device that can not be read) does not hide the products already read in full; the
    // error still goes up to the caller. A product whose endpoints could not all be read is not
    // published: updated with part of its features, its device would lose the others
    const incompleteProducts = context.products.filter((product) => !product.complete);
    if (incompleteProducts.length > 0) {
      logger.warn(
        `Matter: Node ${nodeDetail.nodeId}, not all the endpoints of ${incompleteProducts.length} device(s) could be read: they are left out until the next refresh`,
      );
    }
    nodeDevices = context.products
      .filter((product) => product.complete)
      .map((product) => buildProductDevice(nodeDetail.nodeId, product));
    completeNamingHints(nodeDevices);
    this.devices.push(...nodeDevices);
  }
  logger.info(
    `Matter: Node ${nodeDetail.nodeId} handled, ${nodeDevices.length} device(s) with features (${
      isConnected ? 'connected' : 'offline'
    })`,
  );
}

module.exports = {
  handleNode,
  completeNamingHints,
};

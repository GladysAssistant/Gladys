const { matterExternalIdToSelector } = require('./convertToGladysDevice');

/**
 * @description Builds the Gladys device of a Matter product: the node (its endpoints outside the
 * bridged devices), or a bridged device with its own endpoints (docs/names-and-nodes.md, A.4).
 * Each endpoint was converted on its own (its features keep the path of their endpoint); the
 * product device gathers their features, in the order of the endpoints.
 *
 * Its external_id is `matter:<nodeId>:<path>`: the path of the bridged device for a bridged
 * device (its availability follows the reachability of the bridged device), and for the node the
 * path of its first endpoint with features, so that a product with a single endpoint keeps the
 * device it always had.
 * @param {bigint|string} nodeId - The Matter node ID.
 * @param {object} product - The product: { path, naming: { product, group }, endpoints }, each
 * endpoint being { devicePath, gladysDevice, role }. The path is null for the node.
 * @returns {object} The Gladys device of the product, with matter_naming { product, role, group }.
 * @example
 * buildProductDevice(1234n, { path: null, naming: { product: 'Sensor', group: '' }, endpoints });
 */
function buildProductDevice(nodeId, product) {
  const [firstEndpoint] = product.endpoints;
  const externalId = `matter:${nodeId}:${product.path || firstEndpoint.devicePath}`;
  const endpointWithRole = product.endpoints.find((endpoint) => endpoint.role);
  return {
    ...firstEndpoint.gladysDevice,
    external_id: externalId,
    selector: matterExternalIdToSelector(externalId),
    features: product.endpoints.flatMap((endpoint) => endpoint.gladysDevice.features),
    matter_naming: {
      product: product.naming.product,
      role: endpointWithRole ? endpointWithRole.role : null,
      group: product.naming.group,
    },
  };
}

module.exports = { buildProductDevice };

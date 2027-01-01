/**
 * The orders every picked module takes, or null when none of them declares any:
 * a module that declares no orders is sent every one (spec C.1.1), and several
 * are only offered what they all take (spec A.0.5).
 */
export const commonPilotWireOrders = modules => {
  const declared = modules.map(module => module.supportedOrders || []).filter(orders => orders.length > 0);
  if (declared.length === 0) {
    return null;
  }
  return declared.reduce((common, orders) => common.filter(order => orders.includes(order)));
};

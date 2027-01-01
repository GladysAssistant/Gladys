const logger = require('../../utils/logger');
const { PlatformNotCompatible } = require('../../utils/coreErrors');

const DEFAULT_BASE_PATH = '/var/lib/gladysassistant';

/**
 * @description Compute basePath in host and container from mounted point or give default ones.
 * @returns {Promise} Base path in host/container to store files.
 * @example
 * const { basePathOnContainer, basePathOnHost } = await getGladysBasePath();
 */
async function getGladysBasePath() {
  let basePathOnContainer = DEFAULT_BASE_PATH;
  // Fetch container path mount
  if (process.env.SQLITE_FILE_PATH) {
    const base = process.env.SQLITE_FILE_PATH;
    basePathOnContainer = base.substring(0, base.lastIndexOf('/'));
  }
  // Find mount linked to this path to fetch host path
  let currentContainerId;
  try {
    currentContainerId = await this.getGladysContainerId();
  } catch (e) {
    // Gladys runs directly on the host (no container): the path it reads and
    // writes IS the host path, no container -> host translation is needed.
    if (e instanceof PlatformNotCompatible) {
      return { basePathOnContainer, basePathOnHost: basePathOnContainer };
    }
    throw e;
  }
  const gladysMounts = await this.getContainerMounts(currentContainerId);
  if (gladysMounts) {
    const baseMount = gladysMounts.find((mount) => {
      return mount.Destination === basePathOnContainer;
    });
    if (baseMount) {
      return { basePathOnContainer, basePathOnHost: baseMount.Source };
    }
  }
  // The host path is a guess from here: the folders Gladys prepares stay inside
  // its own container, while Docker creates the ones it mounts in the other
  // containers on the host, owned by root. Nothing fails on the Gladys side, so
  // this line is the only clue when a container cannot write to its data folder.
  logger.warn(
    `No Docker volume is mounted on ${basePathOnContainer} in the Gladys container: using ${DEFAULT_BASE_PATH} as the host folder. ` +
      `The containers started by Gladys (external integrations, MQTT, Zigbee2mqtt...) may not be able to write their data. ` +
      `Compare the volumes of the Gladys container with the installation documentation: https://gladysassistant.com/docs/installation/docker-compose/`,
  );
  return { basePathOnContainer, basePathOnHost: DEFAULT_BASE_PATH };
}

module.exports = {
  getGladysBasePath,
};

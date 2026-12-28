const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { assert: sinonAssert, fake, match } = sinon;

const proxyquire = require('proxyquire').noCallThru();

const { PlatformNotCompatible } = require('../../../utils/coreErrors');
const logger = require('../../../utils/logger');
const DockerodeMock = require('./DockerodeMock.test');

const System = proxyquire('../../../lib/system', {
  dockerode: DockerodeMock,
});
const Job = require('../../../lib/job');

const sequelize = {
  close: fake.resolves(null),
};

const event = {
  on: fake.resolves(null),
  emit: fake.resolves(null),
};

const job = new Job(event);

const config = {
  tempFolder: process.env.TEMP_FOLDER || '/tmp/gladys',
};

describe('system.getGladysBasePath', () => {
  let system;
  const sqliteFilePathBeforeSuite = process.env.SQLITE_FILE_PATH;

  beforeEach(async () => {
    delete process.env.SQLITE_FILE_PATH;
    system = new System(sequelize, event, config, job);
    system.getGladysContainerId = fake.resolves('containerid');
    system.getContainerMounts = fake.resolves([]);
    await system.init();
    // Reset all fakes invoked within init call
    sinon.reset();
    sinon.stub(logger, 'warn');
  });

  afterEach(() => {
    delete process.env.SQLITE_FILE_PATH;
    logger.warn.restore();
    sinon.reset();
  });

  after(() => {
    if (sqliteFilePathBeforeSuite === undefined) {
      delete process.env.SQLITE_FILE_PATH;
    } else {
      process.env.SQLITE_FILE_PATH = sqliteFilePathBeforeSuite;
    }
  });
  it('should return default basePath and warn because no mount', async () => {
    const result = await system.getGladysBasePath();
    expect(result).to.deep.equal({
      basePathOnHost: '/var/lib/gladysassistant',
      basePathOnContainer: '/var/lib/gladysassistant',
    });
    sinonAssert.calledWith(
      logger.warn,
      match('No Docker volume is mounted on /var/lib/gladysassistant in the Gladys container'),
    );
  });
  it('should warn when only the database file is mounted, not its folder', async () => {
    process.env.SQLITE_FILE_PATH = '/src/server/gladys-production.db';
    system.getContainerMounts = fake.resolves([
      {
        Source: '/home/user/gladys-production.db',
        Destination: '/src/server/gladys-production.db',
      },
    ]);
    const result = await system.getGladysBasePath();
    expect(result).to.deep.equal({
      basePathOnHost: '/var/lib/gladysassistant',
      basePathOnContainer: '/src/server',
    });
    sinonAssert.calledWith(logger.warn, match('No Docker volume is mounted on /src/server in the Gladys container'));
  });
  it('should return basePath from mount without SQLITE_FILE_PATH env variable', async () => {
    system.getContainerMounts = fake.resolves([
      {
        Source: '/var/lib/dir_on_host',
        Destination: '/var/lib/gladysassistant',
      },
    ]);
    const result = await system.getGladysBasePath();
    expect(result).to.deep.equal({
      basePathOnHost: '/var/lib/dir_on_host',
      basePathOnContainer: '/var/lib/gladysassistant',
    });
    sinonAssert.neverCalledWith(logger.warn, match('No Docker volume is mounted'));
  });
  it('should return basePath from mount with SQLITE_FILE_PATH env variable', async () => {
    process.env.SQLITE_FILE_PATH = '/var/lib/dummy_directory/data.db';
    system.getContainerMounts = fake.resolves([
      {
        Source: '/var/lib/dir_on_host',
        Destination: '/var/lib/dummy_directory',
      },
    ]);
    const result = await system.getGladysBasePath();
    expect(result).to.deep.equal({
      basePathOnHost: '/var/lib/dir_on_host',
      basePathOnContainer: '/var/lib/dummy_directory',
    });
    sinonAssert.neverCalledWith(logger.warn, match('No Docker volume is mounted'));
  });
  it('should return the local path as host path when Gladys is not containerized', async () => {
    process.env.SQLITE_FILE_PATH = '/home/user/.gladysassistant/gladys.db';
    system.getGladysContainerId = fake.rejects(new PlatformNotCompatible('DOCKER_CONTAINER_ID_NOT_AVAILABLE'));
    const result = await system.getGladysBasePath();
    expect(result).to.deep.equal({
      basePathOnHost: '/home/user/.gladysassistant',
      basePathOnContainer: '/home/user/.gladysassistant',
    });
    sinonAssert.neverCalledWith(logger.warn, match('No Docker volume is mounted'));
  });
  it('should rethrow unexpected errors of getGladysContainerId', async () => {
    system.getGladysContainerId = fake.rejects(new Error('UNEXPECTED'));
    try {
      await system.getGladysBasePath();
      throw new Error('should have thrown');
    } catch (e) {
      expect(e.message).to.equal('UNEXPECTED');
    }
  });
});

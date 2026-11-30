const { expect } = require('chai');
const sinon = require('sinon').createSandbox();
const proxyquire = require('proxyquire').noCallThru();
const path = require('path');
const os = require('os');
const fse = require('fs-extra');
const { DuckDBInstance } = require('@duckdb/node-api');

const GladysGatewayClientMock = require('./GladysGatewayClientMock.test');
const getConfig = require('../../../utils/getConfig');
const { NotFoundError } = require('../../../utils/coreErrors');

const { fake, assert } = sinon;
const Gateway = proxyquire('../../../lib/gateway', {
  '@gladysassistant/gladys-gateway-js': GladysGatewayClientMock,
});

describe('gateway.restoreBackup', () => {
  const variable = {};
  const event = {};
  const sequelize = {};

  let gateway;
  let config;

  beforeEach(async () => {
    const job = {
      wrapper: (type, func) => {
        return async () => {
          return func();
        };
      },
      updateProgress: fake.resolves({}),
    };

    variable.getValue = fake.resolves('key');
    variable.setValue = fake.resolves(null);

    event.on = fake.returns(null);
    event.emit = fake.returns(null);

    // Restore into a throwaway file, NOT the worker's live test database (see
    // gateway.restoreBackupEvent.test.js). Spread getConfig()'s result: it
    // returns a shared object, mutating it would leak to the whole process.
    config = { ...getConfig(), storage: `/tmp/gladys-database-restore-test-${process.pid}.db` };

    const scheduler = {
      scheduleJob: (rule, callback) => {
        return {
          callback,
          rule,
          cancel: () => {},
        };
      },
    };

    sequelize.close = fake.resolves(null);

    gateway = new Gateway(variable, event, {}, sequelize, config, {}, {}, {}, job, scheduler);
  });

  afterEach(() => {
    sinon.reset();
  });

  it('should restore a new style backup (sqlite + duckDB)', async () => {
    const backupFilePath = path.join(__dirname, 'real-gladys-db-backup.db.gz.dbfile');
    const parquetFolderPath = path.join(__dirname, 'gladys_backup_parquet_folder');
    await gateway.restoreBackup(backupFilePath, parquetFolderPath);
    assert.calledOnceWithExactly(sequelize.close);
  });

  describe('DuckDB states', () => {
    let tmpFolder;
    let duckDbBackupFolderPath;
    let restoredDuckDbFilePath;

    beforeEach(async () => {
      tmpFolder = await fse.mkdtemp(path.join(os.tmpdir(), 'gladys-restore-test-'));
      duckDbBackupFolderPath = path.join(tmpFolder, 'gladys-db-backup_2026-1-1-0-0-0_parquet_folder');
      restoredDuckDbFilePath = `${config.storage.replace('.db', '')}.duckdb`;
    });

    afterEach(async () => {
      await fse.remove(tmpFolder);
      await fse.remove(restoredDuckDbFilePath);
      await fse.remove(`${restoredDuckDbFilePath}.wal`);
    });

    // Export a DuckDB database the way gateway.backup does
    const exportDuckDbBackup = async (folderPath) => {
      const instance = await DuckDBInstance.create(':memory:');
      const connection = await instance.connect();
      await connection.run(
        'CREATE TABLE t_device_feature_state (device_feature_id UUID, value DOUBLE, created_at TIMESTAMPTZ)',
      );
      await connection.run(`INSERT INTO t_device_feature_state VALUES
        ('ca91dfdf-55b2-4cf8-a58b-99c0fbf6f5e4', 12.5, '2026-01-01 10:00:00+00'),
        ('ca91dfdf-55b2-4cf8-a58b-99c0fbf6f5e4', 13.5, '2026-01-01 11:00:00+00')`);
      await connection.run(`EXPORT DATABASE '${folderPath}' (FORMAT PARQUET, COMPRESSION ZSTD)`);
      connection.disconnectSync();
      instance.closeSync();
    };

    const readRestoredStates = async () => {
      const instance = await DuckDBInstance.create(restoredDuckDbFilePath);
      const connection = await instance.connect();
      const reader = await connection.runAndReadAll(
        'SELECT device_feature_id, value, created_at FROM t_device_feature_state ORDER BY created_at',
      );
      const rows = reader.getRowObjectsJS();
      connection.disconnectSync();
      instance.closeSync();
      return rows;
    };

    it('should restore the states of the backup', async () => {
      await exportDuckDbBackup(duckDbBackupFolderPath);
      const backupFilePath = path.join(__dirname, 'real-gladys-db-backup.db.gz.dbfile');
      await gateway.restoreBackup(backupFilePath, duckDbBackupFolderPath);
      const rows = await readRestoredStates();
      expect(rows).to.deep.equal([
        {
          device_feature_id: 'ca91dfdf-55b2-4cf8-a58b-99c0fbf6f5e4',
          value: 12.5,
          created_at: new Date('2026-01-01T10:00:00.000Z'),
        },
        {
          device_feature_id: 'ca91dfdf-55b2-4cf8-a58b-99c0fbf6f5e4',
          value: 13.5,
          created_at: new Date('2026-01-01T11:00:00.000Z'),
        },
      ]);
    });

    it('should only restore the data of the backup, not the SQL files of the archive', async () => {
      await exportDuckDbBackup(duckDbBackupFolderPath);
      const schemaFilePath = path.join(tmpFolder, 'from-schema.csv');
      await fse.appendFile(
        path.join(duckDbBackupFolderPath, 'schema.sql'),
        `CREATE TABLE t_extra (id INTEGER);\nCOPY (SELECT 1 AS id) TO '${schemaFilePath}' (FORMAT csv);\n`,
      );
      await fse.appendFile(
        path.join(duckDbBackupFolderPath, 'load.sql'),
        `COPY (SELECT 1 AS id) TO 'from-load.csv' (FORMAT csv);\n`,
      );
      const backupFilePath = path.join(__dirname, 'real-gladys-db-backup.db.gz.dbfile');
      await gateway.restoreBackup(backupFilePath, duckDbBackupFolderPath);
      expect(await fse.pathExists(schemaFilePath)).to.equal(false);
      expect(await fse.pathExists(path.join(duckDbBackupFolderPath, 'from-load.csv'))).to.equal(false);
      const rows = await readRestoredStates();
      expect(rows).to.have.lengthOf(2);
      const instance = await DuckDBInstance.create(restoredDuckDbFilePath);
      const connection = await instance.connect();
      const reader = await connection.runAndReadAll('SELECT table_name FROM duckdb_tables() ORDER BY table_name');
      const tables = reader.getRowObjectsJS().map((row) => row.table_name);
      connection.disconnectSync();
      instance.closeSync();
      expect(tables).to.deep.equal(['t_device_feature_state']);
    });

    it('should not restore the DuckDB states, the backup has no Parquet file', async () => {
      await fse.ensureDir(duckDbBackupFolderPath);
      const backupFilePath = path.join(__dirname, 'real-gladys-db-backup.db.gz.dbfile');
      try {
        await gateway.restoreBackup(backupFilePath, duckDbBackupFolderPath);
        assert.fail();
      } catch (e) {
        expect(e.message).to.include('t_device_feature_state.parquet');
      }
      // the restored database was closed: it can be opened again
      const rows = await readRestoredStates();
      expect(rows).to.deep.equal([]);
    });
  });

  it('should restore a old style backup (just sqlite)', async () => {
    const backupFilePath = path.join(__dirname, 'real-gladys-db-backup.db.gz.dbfile');
    await gateway.restoreBackup(backupFilePath);
    assert.calledOnceWithExactly(sequelize.close);
  });

  it('should restore a backup with error', async () => {
    const backupFilePath = 'this-path-does-not-exist';
    try {
      await gateway.restoreBackup(backupFilePath);
      assert.fail();
    } catch (e) {
      expect(e)
        .instanceOf(NotFoundError)
        .haveOwnProperty('message', 'BACKUP_NOT_FOUND');
    }
  });

  it('should not restore a backup, sqlite file is not a Gladys DB', async () => {
    const backupFilePath = path.join(__dirname, 'this_file_is_not_a_valid_db.dbfile');
    try {
      await gateway.restoreBackup(backupFilePath);
      assert.fail();
    } catch (e) {
      expect(e).haveOwnProperty('message', 'SQLITE_ERROR: no such table: t_user');
    }
  });

  it('should not restore a backup, SQlite DB has no user', async () => {
    const backupFilePath = path.join(__dirname, 'this_db_has_no_users.dbfile');
    try {
      await gateway.restoreBackup(backupFilePath);
      assert.fail();
    } catch (e) {
      expect(e)
        .instanceOf(NotFoundError)
        .haveOwnProperty('message', 'NO_USER_FOUND_IN_NEW_DB');
    }
  });
});

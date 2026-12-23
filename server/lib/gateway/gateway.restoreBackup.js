const fse = require('fs-extra');
const sqlite3 = require('sqlite3');
const { DuckDBInstance } = require('@duckdb/node-api');
const path = require('path');

const { promisify } = require('util');

const db = require('../../models');
const logger = require('../../utils/logger');
const { execFile } = require('../../utils/childProcess');
const { NotFoundError } = require('../../utils/coreErrors');

// `EXPORT DATABASE` writes one Parquet file per table, named after the table
const DUCKDB_BACKUP_PARQUET_FILE = 't_device_feature_state.parquet';

/**
 * @description Replace the local sqlite database with a backup.
 * @param {string} sqliteBackupFilePath - The path of the sqlite backup.
 * @param {string} [duckDbBackupFolderPath] - The path of the DuckDB backup folder.
 * @example
 * restoreBackup('/backup.db');
 */
async function restoreBackup(sqliteBackupFilePath, duckDbBackupFolderPath) {
  logger.info(`Restoring back up ${sqliteBackupFilePath} / ${duckDbBackupFolderPath}`);
  // ensure that the file exists
  const sqliteBackupExists = await fse.pathExists(sqliteBackupFilePath);
  if (!sqliteBackupExists) {
    throw new NotFoundError('BACKUP_NOT_FOUND');
  }
  logger.info('Testing if backup is a valid Gladys SQLite database.');
  // Testing if the backup is a valid backup
  const potentialNewDb = new sqlite3.Database(sqliteBackupFilePath);
  const getAsync = promisify(potentialNewDb.get.bind(potentialNewDb));
  const closeAsync = promisify(potentialNewDb.close.bind(potentialNewDb));
  // Getting the new user
  const rows = await getAsync('SELECT id, email FROM t_user');
  if (!rows || rows.length === 0) {
    throw new NotFoundError('NO_USER_FOUND_IN_NEW_DB');
  }
  // closing the new DB
  await closeAsync();
  logger.info('Backup seems to be a valid file. Restoring.');
  // shutting down the current DB
  await this.sequelize.close();
  // copy the backupFile to the new DB. The dot command is passed as a single
  // argument to sqlite3, with no shell in between: a backup file name can no
  // longer be read as a command.
  await execFile('sqlite3', [this.config.storage, `.restore '${sqliteBackupFilePath}'`]);
  // done!
  logger.info(`SQLite backup restored`);
  if (duckDbBackupFolderPath) {
    // Closing DuckDB current database to release the file handle
    logger.info(`Restoring DuckDB folder ${duckDbBackupFolderPath}`);
    if (db.duckDb) {
      db.duckDb.closeSync();
    }
    // Delete current DuckDB files
    const duckDbFilePath = `${this.config.storage.replace('.db', '')}.duckdb`;
    const duckDbWalFilePath = `${this.config.storage.replace('.db', '')}.duckdb.wal`;
    await fse.remove(duckDbFilePath);
    await fse.remove(duckDbWalFilePath);
    const duckDbInstance = await DuckDBInstance.create(duckDbFilePath);
    const duckDbWriteConnection = await duckDbInstance.connect();
    try {
      // Only the data of the backup is restored. The folder exported by DuckDB
      // also holds `schema.sql` and `load.sql`, but these files are not run (no
      // `IMPORT DATABASE`): the table is created with the schema of Gladys, and
      // its rows are read from the Parquet file of the table, whose path is
      // passed as a bound parameter.
      await duckDbWriteConnection.run(db.DUCKDB_CREATE_DEVICE_FEATURE_STATE_TABLE);
      const parquetFilePath = path.join(duckDbBackupFolderPath, DUCKDB_BACKUP_PARQUET_FILE);
      await duckDbWriteConnection.run(
        `INSERT INTO t_device_feature_state (device_feature_id, value, created_at)
        SELECT device_feature_id, value, created_at FROM read_parquet($1)`,
        [parquetFilePath],
      );
      logger.info(`DuckDB restored with success`);
    } finally {
      duckDbWriteConnection.disconnectSync();
      duckDbInstance.closeSync();
    }
  }
}

module.exports = {
  restoreBackup,
};

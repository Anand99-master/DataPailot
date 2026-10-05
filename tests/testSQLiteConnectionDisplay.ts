import { extractSqliteFilename } from '../src/utils/sqlitePathUtils';
import { SanitizedConnectionInfo } from '../src/types/database';

export function runSQLiteConnectionDisplayTests() {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  const assertTest = (name: string, condition: boolean, errorMsg: string) => {
    if (condition) {
      results.push({ name, passed: true });
    } else {
      results.push({ name, passed: false, error: errorMsg });
    }
  };

  // 1. Windows path extraction
  const winPath = 'C:\\Users\\amans\\Desktop\\Data Analysis Project\\DataPailot\\data\\datapilot_demo.sqlite';
  const winExtracted = extractSqliteFilename(winPath);
  assertTest('Extract filename from Windows absolute path', winExtracted === 'datapilot_demo.sqlite', `Expected "datapilot_demo.sqlite", got "${winExtracted}"`);

  // 2. Unix path extraction
  const unixPath = '/var/lib/datapilot/production_db.db';
  const unixExtracted = extractSqliteFilename(unixPath);
  assertTest('Extract filename from Unix absolute path', unixExtracted === 'production_db.db', `Expected "production_db.db", got "${unixExtracted}"`);

  // 3. Relative path extraction
  const relPath = 'data/datapilot_demo.sqlite';
  const relExtracted = extractSqliteFilename(relPath);
  assertTest('Extract filename from relative path', relExtracted === 'datapilot_demo.sqlite', `Expected "datapilot_demo.sqlite", got "${relExtracted}"`);

  // 4. Windows relative path extraction
  const winRelPath = 'data\\analytics_v2.db';
  const winRelExtracted = extractSqliteFilename(winRelPath);
  assertTest('Extract filename from Windows relative path', winRelExtracted === 'analytics_v2.db', `Expected "analytics_v2.db", got "${winRelExtracted}"`);

  // 5. Fallback handling for empty / invalid paths
  assertTest('Fallback for empty string', extractSqliteFilename('') === 'SQLite Database', 'Failed fallback for empty string');
  assertTest('Fallback for undefined', extractSqliteFilename(undefined) === 'SQLite Database', 'Failed fallback for undefined');
  assertTest('Fallback for trailing slashes', extractSqliteFilename('C:\\data\\') === 'SQLite Database', 'Failed fallback for trailing slash path');

  // 6. SanitizedConnectionInfo formatted display simulation for SQLite
  const sqliteConnectionInfo: SanitizedConnectionInfo = {
    id: 'conn-1',
    type: 'sqlite',
    host: '',
    port: 0,
    database: extractSqliteFilename(winPath),
    username: '',
    filePath: winPath,
    ssl: false,
    isConnected: true
  };

  const sqliteDisplayName = sqliteConnectionInfo.type === 'sqlite'
    ? extractSqliteFilename(sqliteConnectionInfo.database || sqliteConnectionInfo.filePath)
    : sqliteConnectionInfo.database;

  const sqliteSubtitle = sqliteConnectionInfo.type === 'sqlite'
    ? 'SQLite'
    : `${sqliteConnectionInfo.username}@${sqliteConnectionInfo.host}:${sqliteConnectionInfo.port}`;

  assertTest('SQLite connection card display name', sqliteDisplayName === 'datapilot_demo.sqlite', `Expected "datapilot_demo.sqlite", got "${sqliteDisplayName}"`);
  assertTest('SQLite connection card subtitle does NOT render "@:"', sqliteSubtitle === 'SQLite', `Expected "SQLite", got "${sqliteSubtitle}"`);
  assertTest('SQLite connection card does NOT expose full path', !sqliteDisplayName.includes('C:\\Users'), 'Full local path leaked in connection card display name');

  // 7. Non-SQLite connections preserve existing display behavior
  const postgresConnectionInfo: SanitizedConnectionInfo = {
    id: 'conn-2',
    type: 'postgresql',
    host: 'localhost',
    port: 5432,
    database: 'analytics_prod',
    username: 'postgres_user',
    ssl: true,
    isConnected: true
  };

  const pgDisplayName = postgresConnectionInfo.type === 'sqlite'
    ? extractSqliteFilename(postgresConnectionInfo.database || postgresConnectionInfo.filePath)
    : postgresConnectionInfo.database;

  const pgSubtitle = postgresConnectionInfo.type === 'sqlite'
    ? 'SQLite'
    : `${postgresConnectionInfo.username}@${postgresConnectionInfo.host}:${postgresConnectionInfo.port}`;

  assertTest('PostgreSQL connection card display name unchanged', pgDisplayName === 'analytics_prod', `Expected "analytics_prod", got "${pgDisplayName}"`);
  assertTest('PostgreSQL connection card subtitle unchanged', pgSubtitle === 'postgres_user@localhost:5432', `Expected "postgres_user@localhost:5432", got "${pgSubtitle}"`);

  return results;
}

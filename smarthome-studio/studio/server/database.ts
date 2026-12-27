
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';

export function openStudioDatabase(file: string, legacyFile?: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
  const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
  if (version === 6) return db;
  if (![0, 1, 2, 3, 4, 5].includes(version)) throw new Error('Unsupported Studio database version: ' + version);

  if (version === 0) transaction(db, () => db.exec([
    "CREATE TABLE accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL COLLATE NOCASE UNIQUE, name TEXT NOT NULL,",
    "password_hash BLOB NOT NULL, salt BLOB NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','engineer','viewer'))) STRICT;",
    'CREATE TABLE sessions (digest TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,',
    'expires_at INTEGER NOT NULL) STRICT;',
    'CREATE INDEX sessions_by_account ON sessions(account_id);',
    'CREATE TABLE runs (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES accounts(id),',
    'parent_id TEXT REFERENCES runs(id), engine_version TEXT NOT NULL, created_at TEXT NOT NULL,',
    'definition TEXT NOT NULL CHECK(json_valid(definition)), current_second INTEGER NOT NULL DEFAULT 0) STRICT;',
    'CREATE INDEX runs_by_date ON runs(created_at DESC);',
    'CREATE TABLE frames (run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE, second INTEGER NOT NULL,',
    'outdoor_c REAL NOT NULL, total_energy_wh REAL NOT NULL, total_power_w REAL NOT NULL, PRIMARY KEY(run_id,second)) STRICT;',
    'CREATE TABLE checkpoints (run_id TEXT NOT NULL, second INTEGER NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),',
    'PRIMARY KEY(run_id,second), FOREIGN KEY(run_id,second) REFERENCES frames(run_id,second) ON DELETE CASCADE) STRICT;',
    'CREATE TABLE room_samples (run_id TEXT NOT NULL, second INTEGER NOT NULL, room_id TEXT NOT NULL,',
    'temperature_c REAL NOT NULL, humidity_pct REAL NOT NULL, co2_ppm REAL NOT NULL, lux REAL NOT NULL,',
    'airflow_ach REAL NOT NULL, energy_wh REAL NOT NULL, power_w REAL NOT NULL, PRIMARY KEY(run_id,second,room_id),',
    'FOREIGN KEY(run_id,second) REFERENCES frames(run_id,second) ON DELETE CASCADE) STRICT;',
    'CREATE TABLE device_samples (run_id TEXT NOT NULL, second INTEGER NOT NULL, device_id TEXT NOT NULL,',
    "on_flag INTEGER NOT NULL CHECK(on_flag IN (0,1)), online INTEGER NOT NULL CHECK(online IN (0,1)),",
    'failed INTEGER NOT NULL CHECK(failed IN (0,1)), world_x REAL NOT NULL, world_y REAL NOT NULL,',
    'setpoint REAL NOT NULL, power_w REAL NOT NULL, energy_wh REAL NOT NULL, command TEXT,',
    'PRIMARY KEY(run_id,second,device_id), FOREIGN KEY(run_id,second) REFERENCES frames(run_id,second) ON DELETE CASCADE) STRICT;',
    'CREATE TABLE measurements (run_id TEXT NOT NULL, second INTEGER NOT NULL, device_id TEXT NOT NULL,',
    'measured_at REAL NOT NULL, arrived_at REAL NOT NULL CHECK(arrived_at >= measured_at),',
    'value REAL NOT NULL, unit TEXT NOT NULL, valid INTEGER NOT NULL CHECK(valid IN (0,1)),',
    'PRIMARY KEY(run_id,second,device_id), FOREIGN KEY(run_id,second,device_id)',
    'REFERENCES device_samples(run_id,second,device_id) ON DELETE CASCADE) STRICT;',
    'CREATE TABLE vacuum_samples (run_id TEXT NOT NULL, second INTEGER NOT NULL, device_id TEXT NOT NULL,',
    'coverage_pct REAL NOT NULL, area_m2 REAL NOT NULL, cleaning_seconds INTEGER NOT NULL, energy_wh REAL NOT NULL,',
    'collisions INTEGER NOT NULL, dock_returns INTEGER NOT NULL, battery_pct REAL NOT NULL, status TEXT NOT NULL,',
    'PRIMARY KEY(run_id,second,device_id), FOREIGN KEY(run_id,second,device_id)',
    'REFERENCES device_samples(run_id,second,device_id) ON DELETE CASCADE) STRICT;',
    'CREATE TABLE run_events (id INTEGER PRIMARY KEY, run_id TEXT NOT NULL, frame_second INTEGER NOT NULL,',
    'event_second INTEGER NOT NULL, category TEXT NOT NULL, message TEXT NOT NULL,',
    'FOREIGN KEY(run_id,frame_second) REFERENCES frames(run_id,second) ON DELETE CASCADE) STRICT;',
    'CREATE INDEX events_by_frame ON run_events(run_id,frame_second,id);',
    'PRAGMA user_version = 1;',
  ].join('\n')));
  transaction(db, () => {
    if (Number(db.prepare('PRAGMA user_version').get()?.user_version) >= 2) return;
    db.exec("ALTER TABLE accounts ADD COLUMN password_scheme TEXT NOT NULL DEFAULT 'scrypt' CHECK(password_scheme IN ('scrypt','java-pbkdf2'))");
    if (legacyFile && existsSync(legacyFile)) importLegacyAccounts(db, legacyFile);
    db.exec('PRAGMA user_version = 2;');
  });
  transaction(db, () => {
    if (Number(db.prepare('PRAGMA user_version').get()?.user_version) >= 3) return;
    db.exec([
      'CREATE TABLE field_samples (run_id TEXT NOT NULL, second INTEGER NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),',
      'PRIMARY KEY(run_id,second), FOREIGN KEY(run_id,second) REFERENCES frames(run_id,second) ON DELETE CASCADE) STRICT;',
      'PRAGMA user_version = 3;',
    ].join('\n'));
  });
  transaction(db, () => {
    if (Number(db.prepare('PRAGMA user_version').get()?.user_version) >= 4) return;
    db.exec([
      'CREATE TABLE run_patches (id INTEGER PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,',
      'second INTEGER NOT NULL, previous TEXT NOT NULL CHECK(json_valid(previous)),',
      'definition TEXT NOT NULL CHECK(json_valid(definition))) STRICT;',
      'ALTER TABLE device_samples ADD COLUMN mode TEXT;',
      'ALTER TABLE device_samples ADD COLUMN fan REAL;',
      'PRAGMA user_version = 4;',
    ].join('\n'));
  });
  transaction(db, () => {
    if (Number(db.prepare('PRAGMA user_version').get()?.user_version) >= 5) return;
    db.exec([
      'ALTER TABLE room_samples ADD COLUMN noise_db REAL;',
      'ALTER TABLE device_samples ADD COLUMN sound_db REAL;',
      'ALTER TABLE device_samples ADD COLUMN rssi_dbm REAL;',
      'PRAGMA user_version = 5;',
    ].join('\n'));
  });
  transaction(db, () => {
    if (Number(db.prepare('PRAGMA user_version').get()?.user_version) >= 6) return;
    db.exec([
      'CREATE TABLE workspaces (account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,',
      'data TEXT NOT NULL CHECK(json_valid(data)), updated_at TEXT NOT NULL) STRICT;',
      'PRAGMA user_version = 6;',
    ].join('\n'));
  });
  return db;
}

function importLegacyAccounts(db: DatabaseSync, file: string) {
  const legacy = new DatabaseSync(file, { readOnly: true });
  try {
    const columns = legacy.prepare('PRAGMA table_info(users)').all();
    if (!columns.length) return;
    const hasRole = columns.some(column => column.name === 'role');
    const accounts = legacy.prepare(hasRole ? 'SELECT name,salt,hash,role FROM users' : "SELECT name,salt,hash,'user' AS role FROM users").all();
    const insert = db.prepare(
      "INSERT INTO accounts(id,email,name,password_hash,salt,role,password_scheme) VALUES(?,?,?,?,?,?,'java-pbkdf2') ON CONFLICT(email) DO NOTHING",
    );
    for (const account of accounts) {
      if (typeof account.name !== 'string' || !account.name.trim() || account.name.length > 254 ||
          !(account.salt instanceof Uint8Array) || !account.salt.length ||
          !(account.hash instanceof Uint8Array) || account.hash.length !== 32) continue;
      const role = account.role === 'admin' ? 'admin' : 'engineer';
      insert.run(randomUUID(), account.name.trim().toLowerCase(), account.name, account.hash, account.salt, role);
    }
  } finally {
    legacy.close();
  }
}

export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

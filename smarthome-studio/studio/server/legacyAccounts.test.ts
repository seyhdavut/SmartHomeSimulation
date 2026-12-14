import assert from 'node:assert/strict';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Accounts } from './accounts';
import { openStudioDatabase } from './database';

test('legacy Java credentials work in Studio without creating a new account', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'studio-legacy-auth-'));
  const legacyFile = join(directory, 'legacy.sqlite');
  try {
    const legacy = new DatabaseSync(legacyFile);
    try {
      legacy.exec('CREATE TABLE users(name TEXT PRIMARY KEY, salt BLOB, hash BLOB, role TEXT)');
      const salt = randomBytes(16);
      legacy.prepare('INSERT INTO users VALUES (?,?,?,?)').run(
        'OldAdmin', salt, pbkdf2Sync('legacy-password', salt, 120_000, 32, 'sha256'), 'admin',
      );
    } finally {
      legacy.close();
    }
    const db = openStudioDatabase(':memory:', legacyFile);
    try {
      const accounts = new Accounts(db);
      assert.equal(accounts.needsSetup(), false);
      await assert.rejects(accounts.login({ email: 'OldAdmin', password: 'incorrect' }));
      const session = await accounts.login({ email: 'OldAdmin', password: 'legacy-password' });
      assert.equal(session.role, 'admin');
      await accounts.changePassword(
        {
          id: session.id,
          name: session.name,
          email: session.email,
          role: 'admin',
        },
        { current: 'legacy-password', password: 'updated-password' },
      );
      const updated = await accounts.login({ email: 'OldAdmin', password: 'updated-password' });
      assert.equal(updated.id, session.id);
    } finally {
      db.close();
    }
  } finally {
    rmSync(legacyFile, { force: true });
    rmdirSync(directory);
  }
});


import { createHash, pbkdf2, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { UserSession } from '../src/types/studio';
import { transaction } from './database';
import { ApiError } from './errors';

export const roleSchema = z.enum(['admin', 'engineer', 'viewer']);
export type Role = z.infer<typeof roleSchema>;
const passwordSchema = z.string().min(10).max(200);
const emailSchema = z.email().trim().toLowerCase().max(254);
const accountSchema = z.object({
  email: emailSchema, name: z.string().trim().min(1).max(120), password: passwordSchema,
});
const loginSchema = z.object({ email: z.string().trim().toLowerCase().min(1).max(254), password: z.string().min(1).max(200) });
const passwordChangeSchema = z.object({ current: z.string().min(1).max(200), password: passwordSchema });

type Account = Pick<UserSession, 'id' | 'name' | 'email'> & { role: Role };
type LoginRow = Account & { password_hash: Uint8Array; salt: Uint8Array; password_scheme: 'scrypt' | 'java-pbkdf2' };
const derive = promisify(scrypt);
const deriveLegacy = promisify(pbkdf2);
const decoySalt = randomBytes(16);

async function deriveForAccount(password: string, account?: LoginRow) {
  if (account?.password_scheme === 'java-pbkdf2') {
    return deriveLegacy(password, account.salt, 120_000, 32, 'sha256');
  }
  return derive(password, account?.salt ?? decoySalt, 32) as Promise<Buffer>;
}

function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new ApiError(400, result.error.issues[0].message);
  return result.data;
}

export class Accounts {
  constructor(private readonly db: DatabaseSync) {}

  needsSetup() {
    return !this.db.prepare('SELECT 1 FROM accounts LIMIT 1').get();
  }

  async bootstrap(input: unknown): Promise<UserSession> {
    if (!this.needsSetup()) throw new ApiError(403, 'Account setup is closed. Ask an administrator to add your account.');
    const credentials = parse(accountSchema, input);
    const salt = randomBytes(16);
    const hash = await derive(credentials.password, salt, 32) as Buffer;
    return transaction(this.db, () => {
      if (!this.needsSetup()) throw new ApiError(403, 'Account setup is closed.');
      return this.newSession(this.insert(credentials, 'admin', salt, hash));
    });
  }

  async add(input: unknown) {
    const credentials = parse(accountSchema.extend({ role: roleSchema }), input);
    const salt = randomBytes(16);
    const hash = await derive(credentials.password, salt, 32) as Buffer;
    return transaction(this.db, () => this.insert(credentials, credentials.role, salt, hash));
  }

  async login(input: unknown): Promise<UserSession> {
    const { email, password } = parse(loginSchema, input);
    const row = this.db.prepare('SELECT id,name,email,role,password_hash,salt,password_scheme FROM accounts WHERE email=?').get(email) as LoginRow | undefined;
    const hash = await deriveForAccount(password, row);
    if (!row || !timingSafeEqual(hash, row.password_hash)) throw new ApiError(401, 'Invalid username, email or password.');
    return transaction(this.db, () => {
      const current = this.db.prepare('SELECT password_hash FROM accounts WHERE id=?').get(row.id);
      if (!current || !timingSafeEqual(hash, current.password_hash as Uint8Array)) {
        throw new ApiError(401, 'Invalid email or password.');
      }
      return this.newSession(row);
    });
  }

  authenticate(header: string | undefined): Account & { token: string } {
    const token = header?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if (!token) throw new ApiError(401, 'Sign in to continue.');
    const row = this.db.prepare(
      'SELECT a.id,a.email,a.name,a.role FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.digest=? AND expires_at>?',
    ).get(digest(token), Date.now()) as Account | undefined;
    if (!row) throw new ApiError(401, 'Session expired. Sign in again.');
    return { ...row, token };
  }

  async changePassword(account: Account, input: unknown): Promise<UserSession> {
    const { current, password } = parse(passwordChangeSchema, input);
    const previous = this.db.prepare('SELECT password_hash,salt,password_scheme FROM accounts WHERE id=?').get(account.id) as LoginRow;
    const oldHash = await deriveForAccount(current, previous);
    if (!timingSafeEqual(oldHash, previous.password_hash)) throw new ApiError(403, 'Current password is incorrect.');
    const salt = randomBytes(16);
    const hash = await derive(password, salt, 32) as Buffer;
    return transaction(this.db, () => {
      const updated = this.db.prepare("UPDATE accounts SET salt=?, password_hash=?, password_scheme='scrypt' WHERE id=? AND password_hash=?")
        .run(salt, hash, account.id, oldHash);
      if (updated.changes !== 1) throw new ApiError(409, 'Password changed in a different session. Sign in again.');
      this.db.prepare('DELETE FROM sessions WHERE account_id=?').run(account.id);
      return this.newSession(account);
    });
  }

  logout(token: string) {
    this.db.prepare('DELETE FROM sessions WHERE digest=?').run(digest(token));
  }

  list() {
    return this.db.prepare('SELECT id,name,email,role FROM accounts ORDER BY email').all() as Account[];
  }

  private insert(input: { name: string; email: string }, role: Role, salt: Buffer, hash: Buffer): Account {
    if (this.db.prepare('SELECT 1 FROM accounts WHERE email=?').get(input.email)) {
      throw new ApiError(409, 'An account with this email already exists.');
    }
    const account: Account = { id: randomUUID(), name: input.name, email: input.email, role };
    this.db.prepare('INSERT INTO accounts (id,email,name,password_hash,salt,role) VALUES (?,?,?,?,?,?)')
      .run(account.id, account.email, account.name, hash, salt, role);
    return account;
  }

  private newSession(account: Account): UserSession {
    const token = randomBytes(32).toString('hex');
    const now = Date.now();
    this.db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now);
    this.db.prepare('INSERT INTO sessions (digest,account_id,expires_at) VALUES (?,?,?)')
      .run(digest(token), account.id, now + 12 * 3_600_000);
    return { id: account.id, email: account.email, name: account.name, role: account.role, token, mode: 'backend' };
  }
}

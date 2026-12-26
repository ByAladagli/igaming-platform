import { DatabaseSync } from 'node:sqlite';
import { scryptSync, randomBytes, createHash, timingSafeEqual, randomInt } from 'node:crypto';

export const now = () => new Date().toISOString();
export const hash = value => createHash('sha256').update(value).digest('hex');
export function passwordHash(value) { const salt = randomBytes(16).toString('hex'); return `${salt}:${scryptSync(value,salt,64).toString('hex')}`; }
export function passwordMatches(value, stored) { const [salt, expected] = stored.split(':'); if (!salt || !expected) return false; return timingSafeEqual(scryptSync(value,salt,64),Buffer.from(expected,'hex')); }
export function dbOpen(path=':memory:') {
 const db = new DatabaseSync(path); db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
 db.exec(`
 CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('player','admin')),self_excluded_until TEXT,daily_stake_limit_cents INTEGER NOT NULL DEFAULT 100000,limit_changed_at TEXT,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),expires_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS accounts(id INTEGER PRIMARY KEY,owner_id INTEGER REFERENCES users(id),kind TEXT NOT NULL,currency TEXT NOT NULL DEFAULT 'USD',balance_cents INTEGER NOT NULL DEFAULT 0,UNIQUE(owner_id,kind));
 CREATE TABLE IF NOT EXISTS journal(id INTEGER PRIMARY KEY,idem_key TEXT NOT NULL UNIQUE,kind TEXT NOT NULL,reference TEXT NOT NULL,amount_cents INTEGER NOT NULL CHECK(amount_cents>0),created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS postings(id INTEGER PRIMARY KEY,journal_id INTEGER NOT NULL REFERENCES journal(id),account_id INTEGER NOT NULL REFERENCES accounts(id),amount_cents INTEGER NOT NULL CHECK(amount_cents!=0),balance_after_cents INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS postings_account ON postings(account_id,id DESC);
 CREATE TABLE IF NOT EXISTS deposit_requests(id INTEGER PRIMARY KEY,player_id INTEGER NOT NULL REFERENCES users(id),request_id TEXT,amount_cents INTEGER NOT NULL CHECK(amount_cents>0),status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),reviewer_id INTEGER REFERENCES users(id),created_at TEXT NOT NULL,reviewed_at TEXT);
 CREATE TABLE IF NOT EXISTS withdrawal_requests(id INTEGER PRIMARY KEY,player_id INTEGER NOT NULL REFERENCES users(id),request_id TEXT,amount_cents INTEGER NOT NULL CHECK(amount_cents>0),status TEXT NOT NULL CHECK(status IN ('pending','paid','rejected')),reviewer_id INTEGER REFERENCES users(id),created_at TEXT NOT NULL,reviewed_at TEXT);
 CREATE TABLE IF NOT EXISTS markets(id INTEGER PRIMARY KEY,title TEXT NOT NULL,selection TEXT NOT NULL,odds_milli INTEGER NOT NULL CHECK(odds_milli>=1001),status TEXT NOT NULL CHECK(status IN ('open','suspended','settled')),result TEXT CHECK(result IN ('won','lost')),created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS bets(id INTEGER PRIMARY KEY,player_id INTEGER NOT NULL REFERENCES users(id),request_id TEXT,market_id INTEGER NOT NULL REFERENCES markets(id),stake_cents INTEGER NOT NULL CHECK(stake_cents>0),odds_milli INTEGER NOT NULL,status TEXT NOT NULL CHECK(status IN ('open','won','lost','void')),payout_cents INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,settled_at TEXT);
 CREATE TABLE IF NOT EXISTS roulette_rounds(id INTEGER PRIMARY KEY,player_id INTEGER NOT NULL REFERENCES users(id),request_id TEXT NOT NULL,guess INTEGER NOT NULL CHECK(guess BETWEEN 0 AND 36),number INTEGER NOT NULL CHECK(number BETWEEN 0 AND 36),stake_cents INTEGER NOT NULL,payout_cents INTEGER NOT NULL,created_at TEXT NOT NULL,UNIQUE(player_id,request_id));
 CREATE TABLE IF NOT EXISTS support_conversations(id INTEGER PRIMARY KEY,player_id INTEGER NOT NULL REFERENCES users(id),subject TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('open','closed')),created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS support_messages(id INTEGER PRIMARY KEY,conversation_id INTEGER NOT NULL REFERENCES support_conversations(id),author_id INTEGER NOT NULL REFERENCES users(id),body TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,actor_id INTEGER REFERENCES users(id),action TEXT NOT NULL,target TEXT NOT NULL,created_at TEXT NOT NULL);
 `);
 db.exec('CREATE UNIQUE INDEX IF NOT EXISTS accounts_house_kind ON accounts(kind) WHERE owner_id IS NULL');
 for(const table of ['deposit_requests','withdrawal_requests','bets']){const names=db.prepare(`PRAGMA table_info(${table})`).all().map(row=>row.name);if(!names.includes('request_id'))db.exec(`ALTER TABLE ${table} ADD COLUMN request_id TEXT`);db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ${table}_request_unique ON ${table}(player_id,request_id) WHERE request_id IS NOT NULL`)}
 const columns=db.prepare('PRAGMA table_info(users)').all().map(row=>row.name);
 if(!columns.includes('self_excluded_until'))db.exec('ALTER TABLE users ADD COLUMN self_excluded_until TEXT');
 if(!columns.includes('daily_stake_limit_cents'))db.exec('ALTER TABLE users ADD COLUMN daily_stake_limit_cents INTEGER NOT NULL DEFAULT 100000');
 if(!columns.includes('limit_changed_at'))db.exec('ALTER TABLE users ADD COLUMN limit_changed_at TEXT');
 for (const kind of ['treasury','stakes','reserve','paid']) db.prepare('INSERT OR IGNORE INTO accounts(owner_id,kind,currency,balance_cents) VALUES(NULL,?,\'USD\',0)').run(kind);
 return db;
}
export function tx(db,fn){ db.exec('BEGIN IMMEDIATE'); try { const value=fn(); db.exec('COMMIT'); return value; } catch(error){db.exec('ROLLBACK');throw error;} }
export function playerAccount(db,userId){ const row=db.prepare("SELECT id,balance_cents FROM accounts WHERE owner_id=? AND kind='wallet'").get(userId); if(!row) throw new Error('WALLET_NOT_FOUND'); return row; }
export function houseAccount(db,kind){ return db.prepare('SELECT id,balance_cents FROM accounts WHERE owner_id IS NULL AND kind=?').get(kind); }
export function post(db,key,fromId,toId,amount,kind,reference){
 if(!Number.isSafeInteger(amount)||amount<=0||fromId===toId) throw new Error('INVALID_POSTING');
 const existing=db.prepare('SELECT * FROM journal WHERE idem_key=?').get(key);
 if(existing){if(existing.amount_cents!==amount||existing.kind!==kind||existing.reference!==reference)throw new Error('IDEMPOTENCY_CONFLICT');return existing.id;}
 const from=db.prepare('SELECT * FROM accounts WHERE id=?').get(fromId),to=db.prepare('SELECT * FROM accounts WHERE id=?').get(toId);
 if(!from||!to||from.currency!==to.currency)throw new Error('ACCOUNT_MISMATCH');
 if(from.owner_id!==null&&from.balance_cents<amount)throw new Error('INSUFFICIENT_FUNDS');
 const id=Number(db.prepare('INSERT INTO journal(idem_key,kind,reference,amount_cents,created_at) VALUES(?,?,?,?,?)').run(key,kind,reference,amount,now()).lastInsertRowid);
 db.prepare('UPDATE accounts SET balance_cents=balance_cents-? WHERE id=?').run(amount,fromId);
 db.prepare('UPDATE accounts SET balance_cents=balance_cents+? WHERE id=?').run(amount,toId);
 db.prepare('INSERT INTO postings(journal_id,account_id,amount_cents,balance_after_cents) VALUES(?,?,?,?)').run(id,fromId,-amount,from.balance_cents-amount);
 db.prepare('INSERT INTO postings(journal_id,account_id,amount_cents,balance_after_cents) VALUES(?,?,?,?)').run(id,toId,amount,to.balance_cents+amount);
 return id;
}
export const audit=(db,actor,action,target)=>db.prepare('INSERT INTO audit(actor_id,action,target,created_at) VALUES(?,?,?,?)').run(actor,action,target,now());
export const money=value=>Number.isSafeInteger(value)&&value>0&&value<=1_000_000_00;
export const rouletteNumber=()=>randomInt(0,37);

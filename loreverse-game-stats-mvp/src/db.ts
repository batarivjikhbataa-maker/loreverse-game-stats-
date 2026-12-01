import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import session from "express-session";

const file = process.env.DATABASE_PATH || "./data/loreverse.sqlite";
fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
export const db = new Database(file);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
  CREATE TABLE IF NOT EXISTS players (
    steam_id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    avatar_url TEXT,
    profile_url TEXT,
    country_code TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    sess TEXT NOT NULL,
    expire INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_expire_idx ON sessions(expire);
`);

export function savePlayer(p: {
  steamid: string; personaname: string; avatarfull?: string;
  profileurl?: string; loccountrycode?: string;
}) {
  db.prepare(`
    INSERT INTO players (steam_id, display_name, avatar_url, profile_url, country_code, updated_at)
    VALUES (@steamid, @personaname, @avatarfull, @profileurl, @loccountrycode, CURRENT_TIMESTAMP)
    ON CONFLICT(steam_id) DO UPDATE SET
      display_name=excluded.display_name, avatar_url=excluded.avatar_url,
      profile_url=excluded.profile_url, country_code=excluded.country_code,
      updated_at=CURRENT_TIMESTAMP
  `).run({
    steamid: p.steamid, personaname: p.personaname,
    avatarfull: p.avatarfull ?? null, profileurl: p.profileurl ?? null,
    loccountrycode: p.loccountrycode ?? null
  });
}

/** Persistent single-instance SQLite session store; replace with shared storage for multi-instance deployments. */
export class SQLiteSessionStore extends session.Store {
  private getStmt = db.prepare("SELECT sess, expire FROM sessions WHERE sid = ?");
  private setStmt = db.prepare("INSERT INTO sessions (sid, sess, expire) VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET sess=excluded.sess, expire=excluded.expire");
  private destroyStmt = db.prepare("DELETE FROM sessions WHERE sid = ?");
  private touchStmt = db.prepare("UPDATE sessions SET expire = ? WHERE sid = ?");

  get(sid: string, callback: (err: unknown, session?: session.SessionData | null) => void) {
    try {
      const row = this.getStmt.get(sid) as { sess: string; expire: number } | undefined;
      if (!row) return callback(null, null);
      if (row.expire <= Date.now()) { this.destroyStmt.run(sid); return callback(null, null); }
      callback(null, JSON.parse(row.sess) as session.SessionData);
    } catch (err) { callback(err); }
  }
  set(sid: string, value: session.SessionData, callback?: (err?: unknown) => void) {
    try {
      const expires = value.cookie.expires ? new Date(value.cookie.expires).getTime() : Date.now() + 7 * 86400000;
      this.setStmt.run(sid, JSON.stringify(value), expires);
      db.prepare("DELETE FROM sessions WHERE expire <= ?").run(Date.now());
      callback?.();
    } catch (err) { callback?.(err); }
  }
  destroy(sid: string, callback?: (err?: unknown) => void) {
    try { this.destroyStmt.run(sid); callback?.(); } catch (err) { callback?.(err); }
  }
  touch(sid: string, value: session.SessionData, callback?: (err?: unknown) => void) {
    try {
      const expires = value.cookie.expires ? new Date(value.cookie.expires).getTime() : Date.now() + 7 * 86400000;
      this.touchStmt.run(expires, sid); callback?.();
    } catch (err) { callback?.(err); }
  }
}
import express from "express";
import { db } from "./db.js";

export const catalogRouter = express.Router();

db.exec(`
  CREATE TABLE IF NOT EXISTS games (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    publisher TEXT,
    category TEXT,
    enabled INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS game_sources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id TEXT NOT NULL REFERENCES games(id),
    source_key TEXT NOT NULL,
    source_name TEXT NOT NULL,
    source_type TEXT NOT NULL,
    base_url TEXT,
    license_status TEXT NOT NULL DEFAULT 'unknown',
    enabled INTEGER NOT NULL DEFAULT 1,
    UNIQUE(game_id, source_key)
  );
  CREATE TABLE IF NOT EXISTS game_catalog_entities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id TEXT NOT NULL REFERENCES games(id),
    entity_type TEXT NOT NULL,
    external_id TEXT NOT NULL,
    name TEXT NOT NULL,
    locale TEXT NOT NULL DEFAULT 'en_US',
    version TEXT NOT NULL DEFAULT '',
    description TEXT,
    image_url TEXT,
    attributes_json TEXT NOT NULL DEFAULT '{}',
    source_key TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(game_id, entity_type, external_id, locale, version)
  );
  CREATE INDEX IF NOT EXISTS game_catalog_lookup_idx
    ON game_catalog_entities(game_id, entity_type, name);
  CREATE TABLE IF NOT EXISTS game_catalog_sync_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id TEXT NOT NULL,
    source_key TEXT NOT NULL,
    started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    finished_at TEXT,
    status TEXT NOT NULL,
    found INTEGER NOT NULL DEFAULT 0,
    inserted INTEGER NOT NULL DEFAULT 0,
    updated INTEGER NOT NULL DEFAULT 0,
    error TEXT
  );
`);

const games = [
  ["cs2", "Counter-Strike 2", "Valve", "FPS"],
  ["dota2", "Dota 2", "Valve", "MOBA"],
  ["pubg_mobile", "PUBG Mobile", "Tencent", "Battle Royale"],
  ["mobile_legends", "Mobile Legends: Bang Bang", "MOONTON", "MOBA"],
  ["genshin_impact", "Genshin Impact", "HoYoverse", "Action RPG"],
  ["valorant", "VALORANT", "Riot Games", "Tactical FPS"],
  ["free_fire", "Free Fire", "Garena", "Battle Royale"],
  ["honkai_star_rail", "Honkai: Star Rail", "HoYoverse", "Turn-based RPG"],
  ["league_of_legends", "League of Legends", "Riot Games", "MOBA"],
  ["roblox", "Roblox", "Roblox Corporation", "Platform"]
] as const;

const seedGame = db.prepare(`
  INSERT INTO games (id, name, publisher, category) VALUES (?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET name=excluded.name, publisher=excluded.publisher, category=excluded.category
`);
const seed = db.transaction(() => games.forEach(game => seedGame.run(...game)));
seed();

const sourceRows = [
  ["league_of_legends", "riot_ddragon", "Riot Data Dragon", "official_static", "https://ddragon.leagueoflegends.com", "terms_review_required"],
  ["dota2", "odota_dotaconstants", "OpenDota dotaconstants", "community_static", "https://github.com/odota/dotaconstants", "community_license_review_required"],
  ["valorant", "riot_val_content", "Riot VALORANT Content API", "official_api", "https://{region}.api.riotgames.com/val/content/v1/contents", "terms_review_required"],
  ["roblox", "roblox_games", "Roblox Games API", "official_api", "https://games.roblox.com", "terms_review_required"],
  ["cs2", "steam_inventory_schema", "Steam Inventory Schema", "official_or_publisher_data", "https://partner.steamgames.com/doc/features/inventory/schema", "terms_review_required"],
  ["pubg_mobile", "pubgm_editorial", "PUBG Mobile verified editorial catalog", "editorial", null, "permission_required"],
  ["mobile_legends", "mlbb_editorial", "MLBB verified editorial catalog", "editorial", null, "permission_required"],
  ["genshin_impact", "genshin_official_archive", "Genshin official archive", "official_web", "https://genshin.hoyoverse.com", "permission_required"],
  ["free_fire", "garena_editorial", "Garena verified editorial catalog", "editorial", "https://ff.garena.com", "permission_required"],
  ["honkai_star_rail", "hsr_official_archive", "Honkai Star Rail official archive", "official_web", "https://hsr.hoyoverse.com", "permission_required"]
] as const;
const seedSource = db.prepare(`
  INSERT INTO game_sources (game_id, source_key, source_name, source_type, base_url, license_status)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT(game_id, source_key) DO UPDATE SET
    source_name=excluded.source_name, source_type=excluded.source_type,
    base_url=excluded.base_url, license_status=excluded.license_status
`);
db.transaction(() => sourceRows.forEach(row => seedSource.run(...row)))();

catalogRouter.get("/", (req, res) => {
  const gameId = typeof req.query.game === "string" ? req.query.game : null;
  const type = typeof req.query.type === "string" ? req.query.type : null;
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  const gamesList = db.prepare("SELECT id, name, publisher, category FROM games WHERE enabled=1 ORDER BY name").all();
  const where: string[] = [];
  const params: unknown[] = [];
  if (gameId) { where.push("game_id=?"); params.push(gameId); }
  if (type) { where.push("entity_type=?"); params.push(type); }
  const sql = `
    SELECT game_id, entity_type, external_id, name, locale, version,
           description, image_url, attributes_json, source_key, updated_at
    FROM game_catalog_entities ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY game_id, entity_type, name LIMIT ?
  `;
  params.push(limit);
  res.json({ games: gamesList, entities: db.prepare(sql).all(...params) });
});

catalogRouter.get("/:gameId", (req, res) => {
  const game = db.prepare("SELECT id, name, publisher, category FROM games WHERE id=? AND enabled=1").get(req.params.gameId);
  if (!game) return res.status(404).json({ error: "Тоглоомын каталог олдсонгүй" });
  const entities = db.prepare(`
    SELECT entity_type, external_id, name, locale, version, description,
           image_url, attributes_json, source_key, updated_at
    FROM game_catalog_entities WHERE game_id=? ORDER BY entity_type, name
  `).all(req.params.gameId);
  res.json({ game, entities });
});

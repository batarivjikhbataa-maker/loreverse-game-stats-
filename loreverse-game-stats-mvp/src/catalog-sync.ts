import "dotenv/config";
import { createHash } from "node:crypto";
import { db } from "./db.js";
import "./catalog.js";

type CatalogRow = {
  gameId: string; type: string; externalId: string; name: string;
  locale?: string; version?: string; description?: string | null;
  imageUrl?: string | null; attributes?: Record<string, unknown>; sourceKey: string;
};

const upsert = db.prepare(`
  INSERT INTO game_catalog_entities
    (game_id, entity_type, external_id, name, locale, version, description,
     image_url, attributes_json, source_key, content_hash, updated_at)
  VALUES
    (@gameId, @type, @externalId, @name, @locale, @version, @description,
     @imageUrl, @attributes, @sourceKey, @hash, CURRENT_TIMESTAMP)
  ON CONFLICT(game_id, entity_type, external_id, locale, version) DO UPDATE SET
    name=excluded.name, description=excluded.description, image_url=excluded.image_url,
    attributes_json=excluded.attributes_json, source_key=excluded.source_key,
    content_hash=excluded.content_hash, updated_at=CURRENT_TIMESTAMP
  WHERE game_catalog_entities.content_hash != excluded.content_hash
`);
const startRun = db.prepare("INSERT INTO game_catalog_sync_runs (game_id, source_key, status) VALUES (?, ?, 'running')");
const finishRun = db.prepare("UPDATE game_catalog_sync_runs SET finished_at=CURRENT_TIMESTAMP, status=?, found=?, inserted=?, updated=?, error=? WHERE id=?");

async function getJson(url: string): Promise<any> {
  const response = await fetch(url, { headers: { "user-agent": "LOREVERSE-Game-Stats/1.0 (static catalog sync)" }, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).host}`);
  return response.json();
}

async function persist(gameId: string, sourceKey: string, rows: CatalogRow[]) {
  const run = startRun.run(gameId, sourceKey).lastInsertRowid as number;
  let inserted = 0, updated = 0;
  try {
    const write = db.transaction((items: CatalogRow[]) => {
      for (const row of items) {
        const hash = createHash("sha256").update(JSON.stringify(row)).digest("hex");
        const before = db.prepare(`
          SELECT content_hash FROM game_catalog_entities
          WHERE game_id=? AND entity_type=? AND external_id=? AND locale=? AND version IS ?
        `).get(row.gameId, row.type, row.externalId, row.locale ?? "en_US", row.version ?? null) as {content_hash:string} | undefined;
        const result = upsert.run({
          ...row, locale: row.locale ?? "en_US", version: row.version ?? null,
          description: row.description ?? null, imageUrl: row.imageUrl ?? null,
          attributes: JSON.stringify(row.attributes ?? {}), hash
        });
        if (!before) inserted += Number(result.changes > 0);
        else if (before.content_hash !== hash) updated += Number(result.changes > 0);
      }
    });
    write(rows);
    finishRun.run("success", rows.length, inserted, updated, null, run);
    process.stdout.write(`[${gameId}] ${rows.length} fetched, ${inserted} inserted, ${updated} updated\\n`);
  } catch (error) {
    finishRun.run("failed", rows.length, inserted, updated, error instanceof Error ? error.message : "unknown error", run);
    throw error;
  }
}

async function syncLeague() {
  const versions: string[] = await getJson("https://ddragon.leagueoflegends.com/api/versions.json");
  if (!Array.isArray(versions) || !versions[0]) throw new Error("Data Dragon returned no current version");
  const version = versions[0];
  const base = `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US`;
  const [champions, items, runes, spells] = await Promise.all([
    getJson(`${base}/champion.json`), getJson(`${base}/item.json`),
    getJson(`${base}/runesReforged.json`), getJson(`${base}/summoner.json`)
  ]);
  const rows: CatalogRow[] = [];
  for (const c of Object.values(champions.data) as any[]) rows.push({
    gameId:"league_of_legends", type:"champion", externalId:String(c.key), name:c.name,
    version, description:c.title, imageUrl:`https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/${c.image.full}`,
    attributes:{ id:c.id, tags:c.tags, partype:c.partype, stats:c.stats, lore:c.blurb }, sourceKey:"riot_ddragon"
  });
  for (const [id, item] of Object.entries(items.data) as [string, any][]) rows.push({
    gameId:"league_of_legends", type:"item", externalId:id, name:item.name,
    version, description:item.description, imageUrl:`https://ddragon.leagueoflegends.com/cdn/${version}/img/item/${item.image.full}`,
    attributes:{ plaintext:item.plaintext, gold:item.gold, tags:item.tags, maps:item.maps, stats:item.stats }, sourceKey:"riot_ddragon"
  });
  for (const tree of runes as any[]) for (const slot of tree.slots ?? []) for (const rune of slot.runes ?? []) rows.push({
    gameId:"league_of_legends", type:"rune", externalId:String(rune.id), name:rune.name,
    version, description:rune.longDesc, imageUrl:`https://ddragon.leagueoflegends.com/cdn/img/${rune.icon}`,
    attributes:{ treeId:tree.id, treeName:tree.name, shortDesc:rune.shortDesc }, sourceKey:"riot_ddragon"
  });
  for (const [id, spell] of Object.entries(spells.data) as [string, any][]) rows.push({
    gameId:"league_of_legends", type:"summoner_spell", externalId:String(spell.key), name:spell.name,
    version, description:spell.description,
    imageUrl:`https://ddragon.leagueoflegends.com/cdn/${version}/img/spell/${spell.image.full}`,
    attributes:{ id:spell.id, modes:spell.modes, cooldown:spell.cooldown }, sourceKey:"riot_ddragon"
  });
  await persist("league_of_legends", "riot_ddragon", rows);
}

async function syncDota() {
  const base = "https://api.opendota.com/api/constants";
  const [heroes, items, abilities] = await Promise.all([
    getJson(`${base}/heroes`), getJson(`${base}/items`), getJson(`${base}/abilities`)
  ]);
  const rows: CatalogRow[] = [];
  for (const h of Object.values(heroes) as any[]) rows.push({
    gameId:"dota2", type:"hero", externalId:String(h.id), name:h.localized_name,
    description:h.attack_type, imageUrl:h.img ? `https://cdn.cloudflare.steamstatic.com${h.img}` : null,
    attributes:{ primary_attr:h.primary_attr, roles:h.roles, legs:h.legs }, sourceKey:"odota_dotaconstants"
  });
  for (const [id, item] of Object.entries(items) as [string, any][]) {
    if (!item?.dname) continue;
    rows.push({ gameId:"dota2", type:"item", externalId:id, name:item.dname,
      imageUrl:item.img ? `https://cdn.cloudflare.steamstatic.com${item.img}` : null,
      attributes:{ cost:item.cost, cooldown:item.cd, mana_cost:item.mc, qual:item.qual, notes:item.notes },
      sourceKey:"odota_dotaconstants" });
  }
  for (const [id, ability] of Object.entries(abilities) as [string, any][]) {
    if (!ability?.dname) continue;
    rows.push({ gameId:"dota2", type:"ability", externalId:id, name:ability.dname,
      description:ability.desc, attributes:{ behavior:ability.behavior, dmg_type:ability.dmg_type, attrib:ability.attrib },
      sourceKey:"odota_dotaconstants" });
  }
  await persist("dota2", "odota_dotaconstants", rows);
}

const targets = process.argv.slice(2);
const selected = targets.length ? targets : ["league_of_legends", "dota2"];
for (const game of selected) {
  try {
    if (game === "league_of_legends") await syncLeague();
    else if (game === "dota2") await syncDota();
    else throw new Error("No automated connector implemented for this game yet");
  } catch (error) {
    console.error(`[${game}] sync failed:`, error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

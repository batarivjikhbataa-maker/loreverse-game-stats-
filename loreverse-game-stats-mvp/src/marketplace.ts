import express from "express";
import { z } from "zod";

import { randomUUID, timingSafeEqual } from "node:crypto";
import { db } from "./db.js";
import { gameIds, listingInput, reportInput } from "./marketplace-validation.js";

export const marketplaceRouter = express.Router();

db.exec(`
  CREATE TABLE IF NOT EXISTS marketplace_listings (
    id TEXT PRIMARY KEY,
    seller_steam_id TEXT NOT NULL,
    seller_id TEXT,
    game_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    price_mnt INTEGER NOT NULL,
    account_level TEXT,
    server_region TEXT,
    images_json TEXT NOT NULL DEFAULT '[]',
    contact_url TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS marketplace_public_idx
    ON marketplace_listings(status, game_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS marketplace_seller_idx
    ON marketplace_listings(seller_steam_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS marketplace_reports (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL REFERENCES marketplace_listings(id),
    reporter_steam_id TEXT,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);
try { db.exec("ALTER TABLE marketplace_listings ADD COLUMN seller_id TEXT"); } catch { /* already migrated */ }

marketplaceRouter.get("/listings", (req, res) => {
  const game = typeof req.query.game === "string" && gameIds.has(req.query.game) ? req.query.game : null;
  const search = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
  const rawMin = req.query.minPrice;
  const rawMax = req.query.maxPrice;
  const min = typeof rawMin === "string" && rawMin.trim() !== "" ? Number(rawMin) : 0;
  const max = typeof rawMax === "string" && rawMax.trim() !== "" ? Number(rawMax) : 500000000;
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < 0 ||
      min > 500000000 || max > 500000000 || min > max) {
    return res.status(400).json({error:"Үнийн хүрээ буруу байна"});
  }
  const rawPage = typeof req.query.page === "string" ? Number(req.query.page) : 1;
  if (!Number.isInteger(rawPage) || rawPage < 1 || rawPage > 10000) {
    return res.status(400).json({error:"Хуудасны дугаар буруу байна"});
  }
  const page = rawPage;
  const limit = 24;
  const where = ["status='active'", "price_mnt BETWEEN ? AND ?"];
  const params: unknown[] = [min, max];
  if (game) { where.push("game_id=?"); params.push(game); }
  if (search) { where.push("(title LIKE ? OR description LIKE ?)"); params.push(`%${search}%`, `%${search}%`); }
  const total = (db.prepare(`SELECT COUNT(*) AS count FROM marketplace_listings WHERE ${where.join(" AND ")}`).get(...params) as {count:number}).count;
  const rows = db.prepare(`
    SELECT id, COALESCE(seller_id, seller_steam_id) AS sellerId, game_id AS gameId, title, description, price_mnt AS priceMnt,
      account_level AS accountLevel, server_region AS serverRegion,
      images_json AS imagesJson, contact_url AS contactUrl,
      created_at AS createdAt
    FROM marketplace_listings WHERE ${where.join(" AND ")}
    ORDER BY created_at DESC LIMIT ? OFFSET ?
  `).all(...params, limit, (page-1)*limit) as any[];
  res.json({ listings: rows.map(r => ({...r, images: JSON.parse(r.imagesJson), imagesJson: undefined})), total, page, pageSize: limit });
});

marketplaceRouter.get("/admin/listings", (req, res) => {
  const configured = process.env.MARKETPLACE_ADMIN_TOKEN || "";
  const supplied = req.get("x-marketplace-admin-token") || "";
  if (configured.length < 32 || supplied.length !== configured.length || !timingSafeEqual(Buffer.from(supplied), Buffer.from(configured))) {
    return res.status(403).json({error:"Админы эрх шаардлагатай"});
  }
  const rows = db.prepare(`SELECT l.id,l.seller_steam_id AS sellerSteamId,l.game_id AS gameId,l.title,l.description,
    l.price_mnt AS priceMnt,l.account_level AS accountLevel,l.server_region AS serverRegion,l.images_json AS imagesJson,
    l.created_at AS createdAt,l.status AS status,COUNT(r.id) AS reportCount,GROUP_CONCAT(r.reason, ' | ') AS reportReasons
    FROM marketplace_listings l LEFT JOIN marketplace_reports r ON r.listing_id=l.id
    WHERE l.status IN ('pending','active') GROUP BY l.id ORDER BY CASE l.status WHEN 'pending' THEN 0 ELSE 1 END,l.created_at ASC LIMIT 100`).all() as any[];
  res.json({listings:rows.map(r=>({...r,images:JSON.parse(r.imagesJson),reportReasons:r.reportReasons ?? "",imagesJson:undefined}))});
});
marketplaceRouter.post("/listings", (req, res) => {
  const parsed = listingInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error:"Зарын мэдээлэл буруу байна", details:parsed.error.flatten()});
  const value = parsed.data;
  const id = randomUUID();
  db.prepare(`
    INSERT INTO marketplace_listings
      (id,seller_steam_id,seller_id,game_id,title,description,price_mnt,account_level,server_region,images_json,contact_url,status)
    VALUES (?,?,?,?,?,?,?,?,?,?,?, 'pending')
  `).run(id, 'guest:' + req.session.marketplaceSellerId, req.session.marketplaceSellerId!, value.gameId, value.title, value.description, value.priceMnt,
    value.accountLevel, value.serverRegion, JSON.stringify(value.images), value.contactUrl || null);
  res.status(201).json({id, status:"pending", message:"Зар админы шалгалтад орлоо. Баталгаажсаны дараа нийтлэгдэнэ."});
});

marketplaceRouter.get("/mine", (req, res) => {
  if (!req.session.marketplaceSellerId) return res.status(401).json({error:"Худалдагчийн session олдсонгүй"});
  const rows = db.prepare(`
    SELECT id,game_id AS gameId,title,price_mnt AS priceMnt,status,created_at AS createdAt
    FROM marketplace_listings WHERE seller_id=? ORDER BY created_at DESC LIMIT 100
  `).all(req.session.marketplaceSellerId);
  res.json({listings:rows});
});

marketplaceRouter.delete("/listings/:id", (req, res) => {
  const result = db.prepare("UPDATE marketplace_listings SET status='removed', updated_at=CURRENT_TIMESTAMP WHERE id=? AND seller_id=? AND status IN ('pending','active')").run(req.params.id, req.session.marketplaceSellerId!);
  if (!result.changes) return res.status(404).json({error:"Зар олдсонгүй эсвэл устгах боломжгүй"});
  res.status(204).end();
});


marketplaceRouter.delete("/admin/listings/:id", (req, res) => {
  const configured = process.env.MARKETPLACE_ADMIN_TOKEN || "";
  const supplied = req.get("x-marketplace-admin-token") || "";
  if (configured.length < 32 || supplied.length !== configured.length ||
      !timingSafeEqual(Buffer.from(supplied), Buffer.from(configured))) {
    return res.status(403).json({error:"Админы эрх шаардлагатай"});
  }
  const result = db.prepare("UPDATE marketplace_listings SET status='removed', updated_at=CURRENT_TIMESTAMP WHERE id=? AND status IN ('pending','active')")
    .run(req.params.id);
  if (!result.changes) return res.status(404).json({error:"Зар олдсонгүй эсвэл аль хэдийн устгагдсан"});
  res.status(204).end();
});

marketplaceRouter.patch("/admin/listings/:id", (req, res) => {
  const configured = process.env.MARKETPLACE_ADMIN_TOKEN;
  const supplied = req.get("x-marketplace-admin-token") || "";
  if (!configured || configured.length < 32 || supplied.length !== configured.length ||
      !timingSafeEqual(Buffer.from(supplied), Buffer.from(configured))) {
    return res.status(403).json({error:"Админы эрх шаардлагатай"});
  }
  const parsed = z.object({status:z.enum(["active","rejected"])}).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error:"Төлөв буруу байна"});
  const result = db.prepare("UPDATE marketplace_listings SET status=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'")
    .run(parsed.data.status, req.params.id);
  if (!result.changes) return res.status(404).json({error:"Хүлээгдэж буй зар олдсонгүй"});
  res.json({id:req.params.id,status:parsed.data.status});
});

marketplaceRouter.post("/listings/:id/report", (req, res) => {
  const parsed = reportInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error:"Мэдээлэх шалтгаан оруулна уу"});
  const exists = db.prepare("SELECT id FROM marketplace_listings WHERE id=? AND status='active'").get(req.params.id);
  if (!exists) return res.status(404).json({error:"Зар олдсонгүй"});
  db.prepare("INSERT INTO marketplace_reports (id,listing_id,reporter_steam_id,reason) VALUES (?,?,?,?)")
    .run(randomUUID(), req.params.id, req.session.steamId ?? null, parsed.data.reason);
  res.status(201).json({message:"Мэдээллийг хүлээн авлаа"});
});

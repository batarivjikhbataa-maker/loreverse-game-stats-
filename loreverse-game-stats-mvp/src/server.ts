import "dotenv/config";
import express from "express";
import session from "express-session";
import helmet from "helmet";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { savePlayer, SQLiteSessionStore } from "./db.js";
import { getSteamLoginUrl, steamGet, verifySteamAssertion } from "./steam.js";
import aiRouter from "./ai.js";
import { marketplaceRouter } from "./marketplace.js";

declare module "express-session" { interface SessionData { steamId?: string; marketplaceSellerId?: string } }
const app = express();
const port = Number(process.env.PORT || 3000);
const baseUrl = process.env.BASE_URL || `http://localhost:${port}`;
const production = process.env.NODE_ENV === "production";
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT is invalid");
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) throw new Error("SESSION_SECRET must be set to at least 32 characters");
if (production && (!baseUrl.startsWith("https://") || !process.env.STEAM_API_KEY)) throw new Error("Production requires HTTPS BASE_URL and STEAM_API_KEY");

app.disable("x-powered-by");
app.set("trust proxy", production ? 1 : false);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "50kb" }));
app.use(session({
  name: "loreverse.sid", store: new SQLiteSessionStore(), secret: process.env.SESSION_SECRET,
  resave: false, saveUninitialized: false, rolling: true,
  cookie: { httpOnly: true, sameSite: "lax", secure: production, maxAge: 7 * 24 * 60 * 60 * 1000, path: "/" }
}));

const buckets = new Map<string, { count: number; resetAt: number }>();
let lastBucketSweep = 0;
const rateLimit = (limit: number, windowMs: number): express.RequestHandler => (req, res, next) => {
  const key = `${req.ip}:${req.path}`;
  const now = Date.now();
  if (now - lastBucketSweep > 60_000) {
    for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
    lastBucketSweep = now;
  }
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) { bucket = { count: 0, resetAt: now + windowMs }; buckets.set(key, bucket); }
  bucket.count++;
  if (bucket.count > limit) return res.status(429).json({ error: "Хэт олон хүсэлт илгээлээ. Дараа дахин оролдоно уу." });
  next();
};
const requireAuth: express.RequestHandler = (req, res, next) => {
  if (!req.session.steamId) return res.status(401).json({ error: "Нэвтрээгүй байна" });
  next();
};
const validSteamId = z.string().regex(/^\d{17}$/);
const ensureSameOrigin: express.RequestHandler = (req, res, next) => {
  const expectedOrigin = new URL(baseUrl).origin;
  const origin = req.get("origin");
  const referer = req.get("referer");
  let suppliedOrigin = origin;
  if (!suppliedOrigin && referer) {
    try { suppliedOrigin = new URL(referer).origin; } catch { /* rejected below */ }
  }
  if (!suppliedOrigin || suppliedOrigin !== expectedOrigin) {
    return res.status(403).json({ error: "Origin шалгалт амжилтгүй" });
  }
  next();
};
app.use("/api/ai", requireAuth, ensureSameOrigin, aiRouter);
app.use("/api/marketplace", rateLimit(90, 60_000), (req, res, next) => {
  if (req.method !== "GET") return ensureSameOrigin(req, res, next);
  next();
}, (req, _res, next) => {
  if (!req.session.marketplaceSellerId) req.session.marketplaceSellerId = randomUUID();
  next();
}, marketplaceRouter);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.use(express.static(path.resolve(__dirname, "../public")));

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "LOREVERSE GAME STATS", steamConfigured: Boolean(process.env.STEAM_API_KEY), environment: production ? "production" : "development" }));
const safeSteamReturnPath = (value: unknown): string =>
  value === "/marketplace.html" ? "/marketplace.html" : "/";
const steamReturnCookie = "loreverse.steam.return";
const steamReturnCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: production,
  path: "/auth/steam/return"
};
const readCookie = (header: string | undefined, name: string): string | undefined => {
  if (!header) return undefined;
  const prefix = name + "=";
  const item = header.split(";").map(part => part.trim()).find(part => part.startsWith(prefix));
  if (!item) return undefined;
  try { return decodeURIComponent(item.slice(prefix.length)); } catch { return undefined; }
};

app.get("/auth/steam", rateLimit(10, 15 * 60 * 1000), async (req, res, next) => {
  try {
    const returnPath = safeSteamReturnPath(req.query.returnTo);
    res.cookie(steamReturnCookie, returnPath, {
      ...steamReturnCookieOptions,
      maxAge: 10 * 60 * 1000
    });
    // Keep the OpenID callback URL stable. The destination is stored in a short-lived,
    // HttpOnly same-site cookie so Steam/OpenID query handling cannot drop returnTo.
    res.redirect(await getSteamLoginUrl("/"));
  } catch (e) { next(e); }
});
app.get("/auth/steam/return", rateLimit(30, 15 * 60 * 1000), async (req, res, next) => {
  try {
    const returnPath = safeSteamReturnPath(readCookie(req.headers.cookie, steamReturnCookie));
    const steamId = await verifySteamAssertion(req as unknown as Record<string, unknown>, "/");
    res.clearCookie(steamReturnCookie, steamReturnCookieOptions);
    req.session.regenerate(err => {
      if (err) return next(err);
      req.session.steamId = steamId;
      req.session.save(saveErr => saveErr ? next(saveErr) : res.redirect(returnPath));
    });
  } catch (e) { next(e); }
});
app.post("/auth/logout", requireAuth, ensureSameOrigin, (req, res, next) => {
  req.session.destroy(err => {
    if (err) return next(err);
    res.clearCookie("loreverse.sid", { httpOnly: true, sameSite: "lax", secure: production, path: "/" });
    res.status(204).end();
  });
});
app.get("/api/me", requireAuth, rateLimit(60, 60_000), async (req, res, next) => {
  try {
    const data: any = await steamGet("ISteamUser/GetPlayerSummaries", { steamids: req.session.steamId! });
    const player = data.response?.players?.[0];
    if (!player) return res.status(404).json({ error: "Steam профайл олдсонгүй" });
    savePlayer(player); res.json({ player });
  } catch (e) { next(e); }
});
app.get("/api/me/games", requireAuth, rateLimit(30, 60_000), async (req, res, next) => {
  try {
    const data: any = await steamGet("IPlayerService/GetOwnedGames", { steamid: req.session.steamId!, include_appinfo: "1", include_played_free_games: "1" });
    res.json({ games: data.response?.games ?? [], game_count: data.response?.game_count ?? 0 });
  } catch (e) { next(e); }
});
app.get("/api/player/:steamId", rateLimit(60, 60_000), async (req, res, next) => {
  const parsed = validSteamId.safeParse(req.params.steamId);
  if (!parsed.success) return res.status(400).json({ error: "Steam ID буруу байна" });
  try {
    const data: any = await steamGet("ISteamUser/GetPlayerSummaries", { steamids: parsed.data });
    const player = data.response?.players?.[0];
    if (!player) return res.status(404).json({ error: "Профайл олдсонгүй" });
    res.json({ player });
  } catch (e) { next(e); }
});
app.get("/api/leaderboard", (_req, res) => res.json({ entries: [], status: "not_enough_verified_opt_in_data" }));
app.get("/api/compare", rateLimit(30, 60_000), async (req, res, next) => {
  const a = validSteamId.safeParse(req.query.a), b = validSteamId.safeParse(req.query.b);
  if (!a.success || !b.success || a.data === b.data) return res.status(400).json({ error: "Ялгаатай хоёр хүчинтэй 17 оронтой Steam ID шаардлагатай" });
  try {
    const [summary, gamesA, gamesB] = await Promise.all([
      steamGet<any>("ISteamUser/GetPlayerSummaries", { steamids: `${a.data},${b.data}` }),
      steamGet<any>("IPlayerService/GetOwnedGames", { steamid: a.data, include_appinfo: "1", include_played_free_games: "1" }),
      steamGet<any>("IPlayerService/GetOwnedGames", { steamid: b.data, include_appinfo: "1", include_played_free_games: "1" })
    ]);
    const players = summary.response?.players ?? [];
    if (players.length !== 2) return res.status(404).json({ error: "Нэг эсвэл хоёр Steam профайл олдсонгүй. Профайлын нууцлал болон Game details тохиргоог шалгана уу." });
    const mapGames = (items: any[] = []) => new Map(items.map(g => [Number(g.appid), g]));
    const ga = mapGames(gamesA.response?.games), gb = mapGames(gamesB.response?.games);
    const common = [...ga.keys()].filter(id => gb.has(id)).map(id => ({ appid: id, name: ga.get(id)?.name ?? gb.get(id)?.name ?? `App ${id}`, playerA_playtime_forever: ga.get(id)?.playtime_forever ?? 0, playerB_playtime_forever: gb.get(id)?.playtime_forever ?? 0 }));
    res.json({ players, totals: { playerA_games: ga.size, playerB_games: gb.size, common_games: common.length, playerA_minutes: [...ga.values()].reduce((n, g) => n + (g.playtime_forever ?? 0), 0), playerB_minutes: [...gb.values()].reduce((n, g) => n + (g.playtime_forever ?? 0), 0) }, common_games: common, status: "ok" });
  } catch (e) { next(e); }
});
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("Request failed:", err instanceof Error ? err.message : "unknown error");
  res.status(500).json({ error: "Үйлчилгээний хүсэлтийг боловсруулахад алдаа гарлаа" });
});
app.listen(port, () => console.log(`LOREVERSE GAME STATS listening at ${baseUrl}`));

import { z } from "zod";

export const gameIds = new Set([
  "cs2","dota2","pubg_mobile","mobile_legends","genshin_impact",
  "valorant","free_fire","honkai_star_rail","league_of_legends","roblox"
]);

export const listingInput = z.object({
  gameId: z.string().refine(v => gameIds.has(v), "Тоглоом буруу байна"),
  title: z.string().trim().min(8).max(90),
  description: z.string().trim().min(30).max(3000),
  priceMnt: z.number().int().min(1000).max(500000000),
  accountLevel: z.string().trim().max(50).optional().default(""),
  serverRegion: z.string().trim().max(80).optional().default(""),
  images: z.array(z.string().url().max(1000).refine(v => new URL(v).protocol === "https:", "Зураг HTTPS холбоостой байх ёстой")).max(5).optional().default([]),
  contactUrl: z.string().url().max(500).refine(v => new URL(v).hostname === "steamcommunity.com", "Зөвхөн Steam профайлын холбоос зөвшөөрнө").optional().or(z.literal(""))
});
export const reportInput = z.object({ reason: z.string().trim().min(5).max(500) });

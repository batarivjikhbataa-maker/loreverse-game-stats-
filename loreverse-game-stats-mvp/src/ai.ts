import OpenAI from "openai";
import express from "express";
import { z } from "zod";

const router = express.Router();
const openai = process.env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;

const bodySchema = z.object({
  message: z.string().trim().min(1).max(2000)
});

const buckets = new Map<string, { count: number; resetAt: number }>();
router.post("/chat", async (req, res) => {
  if (!openai) {
    return res.status(503).json({
      error: "LOREVERSE AI одоогоор тохируулагдаагүй байна. Админ OpenAI API тохиргоог идэвхжүүлнэ үү."
    });
  }

  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Асуулт 1–2000 тэмдэгт байх шаардлагатай." });
  }

  const identity = String(req.session.steamId || req.ip);
  const now = Date.now();
  const bucket = buckets.get(identity);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(identity, { count: 1, resetAt: now + 60_000 });
  } else if (bucket.count >= 10) {
    return res.status(429).json({ error: "Нэг минутанд 10 хүртэл асуулт илгээх боломжтой. Түр хүлээнэ үү." });
  } else {
    bucket.count++;
  }

  try {
    const response = await openai.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
      instructions: [
        "Чи LOREVERSE платформын Монгол хэлтэй тоглоомын туслах.",
        "Үргэлж Монгол хэлээр, товч бөгөөд ойлгомжтой хариул.",
        "Баталгаажаагүй тоглоомын статистик, item-ийн үнэ, market мэдээллийг зохиож болохгүй.",
        "Энэ эхний хувилбарт тоглоомын бодит мэдээллийн сан болон Steam API tool холбогдоогүй. Ийм өгөгдөл шаардсан үед бодит мэдээлэл шалгаж чадахгүйгээ тодорхой хэл.",
        "Хэрэглэгчээс Steam нууц үг, Steam Guard код, API key хэзээ ч бүү асуу.",
        "Зөвлөмж өгөхдөө таамаглал ба баталгаатай баримтыг ялгаж тайлбарла."
      ].join("\n"),
      input: parsed.data.message,
      max_output_tokens: 700
    });

    const answer = response.output_text?.trim();
    if (!answer) return res.status(502).json({ error: "AI хариулт хоосон ирлээ. Дахин оролдоно уу." });
    res.json({ answer, model: process.env.OPENAI_MODEL || "gpt-4.1-mini" });
  } catch (error) {
    console.error("LOREVERSE AI request failed:", error instanceof Error ? error.message : "unknown error");
    res.status(502).json({ error: "AI үйлчилгээтэй холбогдоход алдаа гарлаа. Дараа дахин оролдоно уу." });
  }
});

export default router;

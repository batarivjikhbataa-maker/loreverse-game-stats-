# LOREVERSE GAME STATS — MVP

Node.js + TypeScript + Express + SQLite дээр суурилсан Steam профайл/тоглоомын статистикийн MVP.

## Шаардлага
- Node.js 20+
- Steam Web API key (серверийн орчинд хадгална)
- Production-д HTTPS бүхий домэйн
- Steam профайлын Game details нийтэд харагдах тохиргоотой байх

## Ажиллуулах
1. `npm install`
2. `.env.example`-ийг `.env` болгон хуулна.
3. `SESSION_SECRET`-ийг дор хаяж 32 тэмдэгттэй санамсаргүй нууцаар солино.
4. `STEAM_API_KEY` болон `BASE_URL` тохируулна.
5. `npm run dev`
6. `http://localhost:3000` нээнэ.

## Хэрэгжсэн
- Steam OpenID нэвтрэлт ба assertion шалгалт
- HttpOnly, SameSite=Lax session cookie
- SQLite-д хадгалагдах session (нэг серверийн instance)
- Steam player summary болон owned games/playtime
- Steam ID формат шалгалт
- Энгийн per-process rate limit
- Хоёр нийтийн Steam профайлын owned games/playtime харьцуулалт
- Health endpoint

## Одоогоор production blocker / хязгаарлалт
- Rate limiter нь нэг process-д ажиллана; олон instance-д Redis зэрэг shared limiter шаардлагатай.
- SQLite session store нь нэг instance-д зориулагдсан; олон instance-д shared session storage шаардлагатай.
- CSRF хамгаалалт нь Origin шалгалт + SameSite cookie-д тулгуурласан; production threat-model болон browser integration test шаардлагатай.
- Leaderboard нь зориудаар хоосон; хэрэглэгчийн opt-in/privacy, баталгаажуулалт болон ranking rules хараахан хэрэгжээгүй.
- Comparison зөвхөн Steam API-аас буцаасан public owned-games/playtime мэдээллийг харьцуулна.
- Steam API key-тэй live integration test, automated unit/e2e test, monitoring, backup/restore, deployment audit хийгдээгүй.
- Steam API бүх тоглоомын дотоод статистик эсвэл achievement-ийг заавал өгдөггүй.

## Аюулгүй байдлын дүрэм
- `.env` болон Steam API key-г GitHub-д commit хийхгүй.
- Steam password эсвэл Steam Guard код хэзээ ч авахгүй.
- Private профайлын өгөгдлийг тойрч авахгүй.
- Leaderboard-д зөвшөөрөлгүй хэрэглэгчийн мэдээлэл оруулахгүй.
- Production-д `BASE_URL` нь HTTPS байх ёстой.

## GitHub
Засварласан хувилбарыг эхлээд тусдаа `development` branch дээр байрлуулах нь зөв. Одоогийн GitHub integration нь branch үүсгэх/код бичих хүсэлтэд 403 буцаасан тул энэ архивыг репозитор руу автоматаар push хийгээгүй.
## LOREVERSE AI — эхний хувилбар

- Нүүр хуудасны баруун доод буланд Монгол хэлтэй AI чат байрлана.
- `POST /api/ai/chat` нь зөвхөн Steam-ээр нэвтэрсэн хэрэглэгчид нээлттэй.
- Хүсэлтийн хэмжээ 2,000 тэмдэгт; нэг хэрэглэгчид минутанд 10 хүсэлт.
- OpenAI API key зөвхөн Render-ийн серверийн environment variable-д хадгалагдана.
- Шаардлагатай тохиргоо: `OPENAI_API_KEY`; сонголтоор `OPENAI_MODEL` (default: `gpt-4.1-mini`).
- API key тохируулаагүй үед endpoint 503 буцаана.
- Эхний хувилбар нь ерөнхий тоглоомын туслах; item/market/Steam статистикийн тусгай AI tool-ууд хараахан холбогдоогүй.
- Production deploy хийхийн өмнө build, API, browser integration test хийх шаардлагатай.

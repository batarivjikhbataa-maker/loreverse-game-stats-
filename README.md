# LOREVERSE GAME STATS

Steam профайл, эзэмшдэг тоглоом болон тоглосон цагийг харуулах MVP.

## Source code
Бүх задласан эх код `loreverse-game-stats-mvp/` хавтаст байрлана.

- Монгол заавар: [README-MN.md](loreverse-game-stats-mvp/README-MN.md)
- Node.js тохиргоо: [package.json](loreverse-game-stats-mvp/package.json)
- Вэб интерфэйс: [public/index.html](loreverse-game-stats-mvp/public/index.html)
- Сервер: [src/server.ts](loreverse-game-stats-mvp/src/server.ts)

## Local development
```bash
cd loreverse-game-stats-mvp
npm install
cp .env.example .env
npm run dev
```

`.env` доторх `SESSION_SECRET` болон `STEAM_API_KEY` утгыг өөрийн нууцаар тохируулна. Нууц түлхүүрийг GitHub-д бүү байршуул.

## Deployment
Deploy хийхдээ project root-ийг `loreverse-game-stats-mvp` гэж тохируулна. Энэ нь Express сервертэй Node.js app; GitHub Pages дангаараа backend ажиллуулахгүй.
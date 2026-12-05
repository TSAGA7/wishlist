# Wishlist share API

Точечный общий доступ: одна ссылка открывает одно желание или один чек-лист. В D1 лежит только снимок и SHA-256 секретов. В R2 — одна фотография. Сырые token и ownerKey в базу не записываются и в логи не попадают.

Фронтенд на GitHub Pages не меняется. Адрес Worker передаётся в сборку как `VITE_SHARE_API_URL`.

## Ресурсы

- D1: `wishlist-shares`
- R2: `wishlist-share-media`
- Worker: `wishlist-share-api`

## Перед выкладкой

Замените `database_id` в `wrangler.toml` на id созданной базы. `ALLOWED_ORIGINS` — точные origin без `*`: прод `https://tsaga7.github.io`, локально `http://localhost:5173` и `http://127.0.0.1:5173`.

```bash
npx wrangler d1 create wishlist-shares
npx wrangler r2 bucket create wishlist-share-media
npx wrangler d1 migrations apply wishlist-shares --remote
npx wrangler deploy
```

В GitHub Actions variable `VITE_SHARE_API_URL` укажите URL Worker, например `https://wishlist-share-api.<account>.workers.dev`, и заново соберите сайт.

Локальная проверка без аккаунта Cloudflare — `node --test share-worker/src/route.test.ts` из корня репозитория (входит в `npm test`).

## Rate limiting

В коде есть предел на один изолят: 30 изменяющих и 120 читающих запросов в минуту с одного IP. Этого мало для продакшена. В Cloudflare dashboard добавьте Rate Limiting rule на `wishlist-share-api`:

- характеристика: IP
- `POST /api/shares` и `POST /api/shares/*/media`: 10 запросов в минуту
- `PUT /api/shares/*`: 30 запросов в минуту
- `GET /api/shares/*`: 60 запросов в минуту

Правило должно отвечать 429. Не логируйте URL: в пути есть bearer token.

Worker не готов к продакшену, пока не проверены CORS, отзыв доступа и сценарий с двух устройств.

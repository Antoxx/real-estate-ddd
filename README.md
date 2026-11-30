# real-estate-ddd

Прототип платформы недвижимости на Node.js: модульный монолит, DDD, гексагональная архитектура,
без фреймворка. Устройство описано в [ARCHITECTURE.md](./ARCHITECTURE.md).

## Запуск

```bash
npm install
npm run dev                 # хранилище в памяти, порт 3000
```

С PostgreSQL:

```bash
docker compose up -d
export PERSISTENCE=postgres DATABASE_URL=postgres://realestate:realestate@localhost:54329/realestate
npm run migrate
npm run dev
```

## Проверки

```bash
npm run typecheck
npm run lint                # ESLint, правила архитектуры (dependency-cruiser), актуальность openapi.json
npm test                    # на хранилище в памяти
TEST_DATABASE_URL=postgres://realestate:realestate@localhost:54329/realestate npm test   # ещё и на PostgreSQL
```

Те же проверки запускают git-хуки из `.githooks/`: `pre-commit` — ESLint и prettier на файлах из
индекса, `pre-push` — `typecheck`, `lint` и `test`. Хуки включаются при `npm install`.

## API

Полный контракт с формами запросов и ответов — в [openapi.json](./openapi.json); работающий сервер
отдаёт его по `GET /openapi.json`. Он получается из кода: `npm run openapi` перезаписывает файл, а
`npm run lint` падает, если файл устарел. Таблица ниже — краткий обзор.

Аутентификация: `POST /sessions` обменивает почту и пароль на токен, токен присылается в заголовке
`Authorization: Bearer <токен>`. Подробно — в [docs/authentication.md](./docs/authentication.md).

Платежи идут через Stripe в тестовом режиме, если задан `STRIPE_SECRET_KEY`; без него деньги не
двигаются. Бронировать может только аккаунт с сохранённой картой. Подробно — в
[docs/payments.md](./docs/payments.md).

Что улучшать дальше — в [docs/roadmap.md](./docs/roadmap.md).

Суммы — в минорных единицах.

| Метод и путь | Действие |
|---|---|
| `POST /accounts`, `GET /accounts/:id` | Аккаунт; при регистрации задаётся пароль |
| `POST /sessions`, `POST /sessions/current/revoke` | Вход и выход |
| `POST /payment-methods`, `GET /payment-methods/current` | Карта, с которой списываются оплаты |
| `POST /properties`, `GET /properties/:id` | Объект недвижимости |
| `POST /agencies`, `POST /agencies/:id/agents` | Агентство и риелторы |
| `POST /mandates`, `POST /mandates/:id/revoke` | Поручение владельца агентству |
| `POST /listings`, `GET /listings/:id` | Объявление |
| `GET /listings` | Поиск опубликованных объявлений: `offer_type`, `property_kind`, `currency`, `max_price` (только вместе с `currency`), `city`, `available_from` + `available_to` (свободные даты, только посуточные, срок не короче минимального), `limit`, `after` (курсор следующей страницы). Ответ — `{ items, total, nextCursor }`: по валюте, внутри валюты дешёвые первыми |
| `POST /listings/:id/{publish,suspend,close}` | Статус объявления |
| `POST /bookings`, `GET /bookings/:id` | Посуточная бронь. Мгновенная отвечает статусом `awaiting_payment`; итог оплаты (`confirmed` или `payment_failed`) виден позже в `GET /bookings/:id` |
| `POST /bookings/:id/{confirm,reject,cancel}` | Ответ владельца, отмена. Принятая заявка отвечает `awaiting_payment`. Ответ на отмену содержит `refund` — сумму, которая вернётся гостю |
| `POST /deals`, `GET /deals/:id` | Заявка на покупку или аренду |
| `POST /deals/:id/{agree,sign,close,withdraw}` | Ход сделки. Подписание аренды отвечает статусом `signing`; итог (`signed` или возврат в `terms_agreed` с `signingFailure`) виден позже в `GET /deals/:id`. Закрытие так же отвечает `closing`; итог — `closed` или возврат в `signed` с `closingFailure` |
| `GET /ops/outbox`, `GET /ops/outbox/dead`, `POST /ops/outbox/dead/:id/retry`, `POST /ops/search/rebuild` | Служебные: состояние очереди событий и пересборка read-модели поиска. Существуют, только если задан `OPS_TOKEN`; требуют заголовок `X-Ops-Token` |

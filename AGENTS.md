# Руководство для AI-агентов

Прототип платформы недвижимости: модульный монолит, DDD, гексагональная архитектура, Node.js без
фреймворка. Перед изменениями прочитай [ARCHITECTURE.md](./ARCHITECTURE.md): там контексты,
доменные правила и известные упрощения.

## Команды

```bash
npm run dev          # сервер с хранилищем в памяти, порт 3000
npm run typecheck    # tsc --noEmit
npm run lint         # ESLint + правила архитектуры (dependency-cruiser)
npm run format       # prettier + автоисправления ESLint
npm test             # vitest на хранилище в памяти
```

Тесты на PostgreSQL:

```bash
docker compose up -d
TEST_DATABASE_URL=postgres://realestate:realestate@localhost:54329/realestate npm test
```

Git-хуки лежат в `.githooks/` и включаются при `npm install` (скрипт `prepare` задаёт
`core.hooksPath`). `pre-commit` проверяет ESLint и prettier только на файлах из индекса, `pre-push`
запускает `typecheck`, `lint` и `test` на хранилище в памяти. Разово пропустить — `--no-verify`.

Задача готова, когда проходят `typecheck`, `lint` и `test`. Если менялся код в
`adapters/out/persistence` или `shared/infra/persistence`, тесты нужно прогнать и на PostgreSQL.

## Где что лежит

```
src/modules/<context>/
  domain/                 агрегаты, value objects, политики, доменные сервисы
  application/ports.ts    выходные порты и контекст use cases
  application/use_cases/  один сценарий — один файл
  application/index.ts    набор use cases модуля
  adapters/in/            HTTP-роутер, таймеры, подписки на события
  adapters/out/           хранилища и адаптеры к другим модулям
  facade.ts               что модуль обещает другим модулям
  events.ts               какие события модуль объявляет
  module.ts               фабрика модуля
  index.ts                точка входа снаружи (вместе с events.ts)
src/shared/kernel/        базовые типы домена, без единого импорта наружу
src/shared/application/   порты Clock, UnitOfWork, EventPublisher, EventSubscriber, Logger, Actor
src/shared/infra/         конфиг, HTTP-обвязка, логгер, шина событий, хранилища, заглушка платежей
src/main/                 composition root, выбор хранилища, сервер, миграции
test/                     сквозные сценарии по HTTP
```

Контексты: `identity`, `property`, `agency`, `listing`, `booking`, `deal`.

Роль и форма каждого файла модуля с примерами — в разделе «Файлы модуля» в
[ARCHITECTURE.md](./ARCHITECTURE.md). Новый файл модуля пиши по этим шаблонам.

## Правила зависимостей

Их проверяет `npm run lint`. Не ослабляй `.dependency-cruiser.cjs`, чтобы код прошёл: исправляй код.

1. `domain` импортирует только свой `domain` и `shared/kernel`. Никаких npm-пакетов.
2. `application` импортирует свой `domain`, свой `application`, `shared/kernel` и
   `shared/application`. Никаких адаптеров, Express, Kysely, zod.
3. Другой модуль доступен только через его `index.ts` или `events.ts` и только из `adapters/` или
   `module.ts`. `events.ts` импортирует только `domain` своего модуля.
4. `shared` не импортирует модули.
5. Циклов между файлами нет. Роутер берёт тип use cases из `application/index.ts`, не из `module.ts`.

Граф модулей: `agency → property`; `listing → property, agency`; `booking → listing`;
`deal → listing`. На события `deal` подписаны `listing`, `booking` и `property`, на события
`booking` — `listing`: это зависимость от `<module>/events.ts`, а не от модуля. Новая зависимость
не должна создавать цикл.

## Соглашения

Стиль кода описан в [.ai/docs/code-style-conventions.md](./.ai/docs/code-style-conventions.md):
именование, форматирование, JSDoc, обработка ошибок, тесты. Прочитай его перед тем, как писать код.
Главное оттуда: файлы в snake_case, отступ 4 пробела, `type` вместо `interface`, приватные члены
через `#`, булевы переменные с `is`/`has`/`can`, JSDoc на английском у всего экспортируемого.

Соглашения этого проекта сверх общего стиля:

- **Ошибки** — домен и application бросают только `DomainError` (`invariant`, `notFound`,
  `forbidden`, `conflict` из `shared/kernel/errors.ts`). HTTP-статус выбирает `errorHandler`.
- **Агрегат** наследует `AggregateRoot`, имеет приватный конструктор, фабричный статический метод,
  `restore(snapshot)` и `toSnapshot()`. Состояние меняют только методы агрегата. Статический метод
  нельзя называть `apply`: он конфликтует с `Function.prototype.apply`.
- **Value objects** — неизменяемые простые объекты и функции над ними (`Money`, `DateRange`).
  Они должны сериализоваться в JSON без потерь: снимок агрегата хранится как есть.
- **Даты** — календарный день это строка `YYYY-MM-DD` (`LocalDate`), диапазон полуоткрытый.
  Текущее время берётся только из порта `Clock`, никогда из `new Date()` в домене или use case.
- **Деньги** — целое число минорных единиц и код валюты.
- **Use case** — функция `(ctx) => async (actor, input) => snapshot`. Права проверяет use case или
  агрегат, а не роутер. Запись оборачивается в `ctx.uow.run`.
- **Правило внутри одного агрегата** проверяет агрегат. **Правило на несколько агрегатов** —
  доменный сервис: чистая функция в `domain/`, которой use case передаёт загруженные агрегаты. Сервис
  не загружает и не сохраняет. Use case правил не содержит. Как выбрать место для правила —
  в [docs/domain-services.md](./docs/domain-services.md).
- **Спросить другой модуль — фасад, сообщить о случившемся — событие.** Событие записывает агрегат
  (`this.record`), публикует use case после сохранения (`ctx.events.publish(x.pullEvents())`).
  Подписчик выполняется в той же транзакции, и его ошибка отменяет всю операцию. Подписчики одного
  события не должны зависеть от порядка вызова.
- **Общий язык** — `PropertyKind` и `OfferType` в `shared/kernel/published_language.ts`. Добавляй
  туда понятие, только если оно одинаково значит во всех контекстах.
- **Логи** — только через порт `Logger`, не через `console`. Сообщение — неизменная фраза,
  переменное — полями из словаря `LogFields`. Подробности — в разделе 4.2 стиля кода.
- **HTTP** — пути и query-параметры в snake_case, поля JSON-тела в camelCase.
- **Документация** — на русском.

## Типовые задачи

**Новый use case**

1. Поведение — методом агрегата в `domain/`, с юнит-тестом рядом (`*.spec.ts`). Если правило
   охватывает несколько агрегатов — функцией доменного сервиса там же.
2. Файл в `application/use_cases/`, регистрация в `application/index.ts`.
3. Нужна внешняя зависимость — новый порт в `application/ports.ts` и адаптер в `adapters/out/`.
4. Маршрут и zod-схема в `adapters/in/http/router.ts`.
5. Сценарий в `test/e2e.spec.ts`, строка в таблице API в `README.md`.

**Новый метод репозитория**

Реализуй его в обоих файлах — `in_memory.ts` и `postgres.ts` — с одинаковым поведением.
Если запросу нужна колонка, добавь её в `Database` и новой миграцией в
`shared/infra/persistence/postgres/migrations.ts`. Применённую миграцию не редактируй.

**Вызов другого модуля**

1. Метод в `facade.ts` модуля-владельца, реализация в его `module.ts`.
2. Порт в `application/ports.ts` модуля-потребителя, описанный в его собственных терминах.
3. Адаптер в `adapters/out/`, который переводит фасад в порт.
4. Передача фасада в `src/main/composition_root.ts`.

**Реакция на событие другого модуля**

1. Use case в модуле-подписчике, названный в его терминах (`blockPropertyForLease`, не `onDealSigned`).
2. Подписка в `adapters/in/events/`: тип события из `<module>/events.ts`, вызов use case.
3. Вызов функции подписки в `module.ts`, шина приходит зависимостью `events`.

**Новое событие**

1. Тип в `domain/events.ts` модуля: имя в прошедшем времени, простые данные, всё, что нужно
   подписчику, чтобы не спрашивать модуль обратно.
2. `this.record(event)` в методе агрегата, который меняет состояние; юнит-тест рядом.
3. Реэкспорт типа из `events.ts` модуля.

**Новое поле или фильтр в поиске объявлений**

Как устроена read-модель — в [docs/search-read-model.md](./docs/search-read-model.md).

1. Поле в `ListingCard`, фильтр в `ListingSearchCriteria` (`listing/application/ports.ts`).
2. Заполнение в use case `showInSearch`.
3. Оба адаптера `ListingSearchIndex`: `in_memory.ts` и `postgres.ts`; колонка — в `Database` и новой
   миграцией, которая заполняет её для уже опубликованных объявлений.
4. Параметр в zod-схеме роутера, сценарий в `test/e2e.spec.ts`.

**Новый модуль**

Скопируй раскладку существующего, экспортируй фабрику и адаптеры хранения из `index.ts`, добавь
хранилища в `src/main/persistence.ts`, сборку — в `composition_root.ts`, таблицы — в `Database`,
миграцию и список `TABLES` в `postgres/testing.ts`.

## Чего не делать

- Не добавляй фреймворк, DI-контейнер, ORM, шины команд и запросов или outbox: это осознанные
  решения прототипа. Read-модель заводи только под чтение, которое агрегаты не могут отдать дёшево.
- Не импортируй внутренности другого модуля и не читай его таблицы.
- Не вызывай фасад другого модуля, чтобы он что-то изменил у себя: запиши событие, пусть он
  подпишется. Фасад — для вопросов.
- Не переноси инвариант из агрегата в ограничение базы: ограничение может только дублировать его.
- Не обходи хуки через `--no-verify`, чтобы протолкнуть код, который не проходит проверки.
- Не коммить и не пушь без просьбы пользователя.

## Ревью

Ревьюишь изменение или проверяешь свой дифф перед сдачей — иди по [REVIEW.md](./REVIEW.md):
приоритеты, уровни важности замечаний, контрольный список по слоям и антипаттерны.

Изменил архитектурное решение или доменное правило — обнови `ARCHITECTURE.md` в той же правке.

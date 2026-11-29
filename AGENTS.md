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
  domain/                 агрегаты, value objects, политики
  application/ports.ts    выходные порты и контекст use cases
  application/use_cases/  один сценарий — один файл
  application/index.ts    набор use cases модуля
  adapters/in/            HTTP-роутер, таймеры
  adapters/out/           хранилища и адаптеры к другим модулям
  facade.ts               что модуль обещает другим модулям
  module.ts               фабрика модуля
  index.ts                единственная точка входа снаружи
src/shared/kernel/        базовые типы домена, без единого импорта наружу
src/shared/application/   порты Clock, UnitOfWork, Logger, Actor
src/shared/infra/         конфиг, HTTP-обвязка, логгер, хранилища, заглушка платежей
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
3. Другой модуль доступен только через его `index.ts` и только из `adapters/` или `module.ts`.
4. `shared` не импортирует модули.
5. Циклов между файлами нет. Роутер берёт тип use cases из `application/index.ts`, не из `module.ts`.

Граф модулей: `agency → property`; `listing → property, agency`; `booking → listing`;
`deal → listing, booking, property`. Новая зависимость не должна создавать цикл.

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
- **Правило на несколько агрегатов** проверяет use case; правило внутри одного агрегата — агрегат.
- **Общий язык** — `PropertyKind` и `OfferType` в `shared/kernel/published_language.ts`. Добавляй
  туда понятие, только если оно одинаково значит во всех контекстах.
- **Логи** — только через порт `Logger`, не через `console`. Сообщение — неизменная фраза,
  переменное — полями из словаря `LogFields`. Подробности — в разделе 4.2 стиля кода.
- **HTTP** — пути и query-параметры в snake_case, поля JSON-тела в camelCase.
- **Документация** — на русском.

## Типовые задачи

**Новый use case**

1. Поведение — методом агрегата в `domain/`, с юнит-тестом рядом (`*.spec.ts`).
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

**Новый модуль**

Скопируй раскладку существующего, экспортируй фабрику и адаптеры хранения из `index.ts`, добавь
хранилища в `src/main/persistence.ts`, сборку — в `composition_root.ts`, таблицы — в `Database`,
миграцию и список `TABLES` в `postgres/testing.ts`.

## Чего не делать

- Не добавляй фреймворк, DI-контейнер, ORM, CQRS или шину событий: это осознанные решения прототипа.
- Не импортируй внутренности другого модуля и не читай его таблицы.
- Не полагайся на откат в in-memory хранилище: его нет. Шаги, которые могут упасть, ставь первыми.
- Не переноси инвариант из агрегата в ограничение базы: ограничение может только дублировать его.
- Не обходи хуки через `--no-verify`, чтобы протолкнуть код, который не проходит проверки.
- Не коммить и не пушь без просьбы пользователя.

## Ревью

Ревьюишь изменение или проверяешь свой дифф перед сдачей — иди по [REVIEW.md](./REVIEW.md):
приоритеты, уровни важности замечаний, контрольный список по слоям и антипаттерны.

Изменил архитектурное решение или доменное правило — обнови `ARCHITECTURE.md` в той же правке.

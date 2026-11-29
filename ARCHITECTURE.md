# Архитектура

Прототип платформы недвижимости: объявления о продаже и аренде, посуточное бронирование,
сделки покупки и длительной аренды. Цель — показать DDD на Node.js без фреймворка.

## Основные решения

| Решение | Что это значит |
|---|---|
| Модульный монолит | Один процесс, одна база. Каждый bounded context — папка в `src/modules`. |
| Гексагональные слои | `domain` ← `application` ← `adapters`. Зависимости идут только внутрь. |
| Без фреймворка | Express 5 — входной адаптер. Модули собирает руками `src/main/composition_root.ts`. |
| Без CQRS и событий | Модули вызывают друг друга синхронно через фасады. |
| База за портами | Два набора адаптеров: in-memory и PostgreSQL (Kysely). Домен не знает, какой включён. |

## Контексты

| Модуль | Отвечает за | Агрегаты | Зависит от |
|---|---|---|---|
| `identity` | Аккаунты | `Account` | — |
| `property` | Объект недвижимости и его владелец | `Property` | — |
| `agency` | Агентства, риелторы, поручения владельцев | `Agency`, `Mandate` | `property` |
| `listing` | Предложение: продажа, длительная или посуточная аренда | `Listing` | `property`, `agency` |
| `booking` | Посуточная аренда: занятые даты и брони | `Calendar`, `Booking` | `listing` |
| `deal` | Покупка и длительная аренда от заявки до закрытия | `Deal` | `listing`, `booking`, `property` |

Граф зависимостей ацикличен. Порядок сборки модулей в composition root повторяет его.

## Структура модуля

```
src/modules/booking/
  domain/                 агрегаты, value objects, политики
  application/
    ports.ts              выходные порты и контекст use cases
    use_cases/            один сценарий — один файл
    index.ts              набор use cases модуля
  adapters/
    in/http/              Express-роутер, zod-схемы
    in/scheduler/         таймер истечения удержаний
    out/persistence/      in_memory.ts и postgres.ts
    out/listing_catalog.ts  адаптер к фасаду другого модуля
  facade.ts               что модуль обещает другим модулям
  module.ts               фабрика: порты на входе, роутер и фасад на выходе
  index.ts                единственный файл, который можно импортировать снаружи
```

### Файлы модуля

Каждый модуль собран из одних и тех же файлов. Ниже — роль каждого и его форма на примере `booking`.

#### `domain/` — модель

Агрегаты, value objects и политики. Здесь живут все правила, которые можно проверить, глядя на
один агрегат. Слой не знает ни о базе, ни о HTTP, ни о других модулях.

Агрегат всегда устроен одинаково:

```ts
export type BookingSnapshot = Snapshot<BookingId> & { status: BookingStatus /* ... */ };

export class Booking extends AggregateRoot<BookingId> {
    #status: BookingStatus;

    private constructor(/* ... */) {}          // снаружи агрегат не создать в неверном состоянии

    static place(input: { /* ... */ }): Booking {}        // фабрика: рождение с проверкой правил
    static restore(s: BookingSnapshot): Booking {}        // из хранилища, без проверок

    confirm(now: Date): void {}                // поведение: единственный способ изменить состояние
    toSnapshot(): BookingSnapshot {}           // плоские данные для хранилища и ответа
}
```

- Имя фабрики — глагол предметной области (`place`, `register`, `grant`, `open`), не `create`.
- Время приходит параметром (`now`), а не берётся внутри.
- Нарушение правила — `DomainError` через `invariant` или `conflict`.

#### `application/ports.ts` — что модулю нужно от мира

Выходные порты и контекст use cases. Порт описан в терминах самого модуля, а не того, кто его
реализует: `booking` объявляет `ListingCatalog` с методом `findBookable`, хотя модуль `listing`
ничего не знает о «бронируемости».

```ts
export type BookingRepository = {
    save(booking: Booking): Promise<void>;
    findById(id: BookingId): Promise<Booking | null>;
};

export type ListingCatalog = {
    findBookable(listingId: ListingId): Promise<BookableListing | null>;
    canManage(listingId: ListingId, accountId: AccountId): Promise<boolean>;
};

/** Всё, что получает каждый use case модуля. */
export type BookingContext = {
    bookings: BookingRepository;
    calendars: CalendarRepository;
    listings: ListingCatalog;
    payments: PaymentGateway;
    clock: Clock;
    uow: UnitOfWork;
    holdTtlHour: number;
};
```

- Репозиторий принимает и возвращает агрегаты, не строки таблицы.
- Репозиторий есть только у агрегата, по одному на каждый.
- Входных портов отдельными типами нет: входной порт — это сам use case.

#### `application/use_cases/` — сценарии

Один файл — один сценарий. Use case — функция, которая получает контекст и возвращает обработчик:

```ts
export const requestBooking =
    (ctx: BookingContext) =>
    (actor: Actor, input: RequestBookingInput): Promise<BookingSnapshot> =>
        ctx.uow.run(async () => {
            // 1. загрузить агрегаты через порты
            // 2. проверить права и правила, которые охватывают несколько агрегатов
            // 3. вызвать методы агрегатов
            // 4. сохранить и вернуть снимок
        });
```

- Первый параметр — `Actor`, если действие совершает пользователь. У системных сценариев
  (`expireStaleHolds`, `blockDates`) его нет.
- Use case не содержит правил одного агрегата: он их вызывает.
- Наружу отдаётся снимок, не агрегат.

#### `application/index.ts` — набор use cases

Связывает все сценарии с контекстом и даёт их общий тип. От него зависят входные адаптеры и
`module.ts`.

```ts
export const bookingUseCases = (ctx: BookingContext) => ({
    requestBooking: requestBooking(ctx),
    decideBooking: decideBooking(ctx),
    // ...
});
export type BookingUseCases = ReturnType<typeof bookingUseCases>;
```

#### `adapters/in/` — кто вызывает модуль

Входной адаптер переводит внешний вызов в вызов use case и ничего не решает сам.

- `http/router.ts` — функция `bookingRouter(useCases): Router`. Обработчик делает три вещи:
  разбирает вход zod-схемой, берёт `Actor` из запроса, вызывает use case. Ошибки не ловит.
- `scheduler/` — то же для таймера: вызывает use case по расписанию.

#### `adapters/out/` — кто реализует порты

- `persistence/in_memory.ts` и `persistence/postgres.ts` — по фабрике на файл:
  `inMemoryBookingPersistence()` и `postgresBookingPersistence(pg)`. Обе возвращают один и тот же
  набор репозиториев и ведут себя одинаково.
- Адаптер к другому модулю (`listing_catalog.ts`) — антикоррупционный слой: принимает чужой фасад и
  возвращает порт этого модуля. Здесь и только здесь чужая модель переводится в свою.

```ts
export const listingCatalog = (listing: ListingFacade): ListingCatalog => ({
    findBookable: async (listingId) => {
        const view = await listing.findListing(listingId);
        if (!view || view.status !== 'published' || view.offer.type !== 'short_term_rent') {
            return null;
        }
        return { id: view.id, nightlyRate: view.offer.nightlyRate /* ... */ };
    },
    canManage: (listingId, accountId) => listing.canManage(listingId, accountId),
});
```

#### `facade.ts` — что модуль обещает другим модулям

Только тип. В нём то, что нужно соседям, и ничего сверх: фасад уже, чем набор use cases.
Методы фасада системные — без `Actor`: права проверил тот, кто вызывает.

```ts
export type BookingFacade = {
    blockDates(listingId: ListingId, range: DateRange, ref: string): Promise<void>;
    cancelFutureBookings(listingId: ListingId, from: LocalDate): Promise<number>;
};
```

Модуль, от которого никто не зависит (`deal`), фасада не имеет.

#### `module.ts` — фабрика модуля

Единственное место, где модуль собирается целиком. На входе — репозитории, фасады других модулей и
общие порты; на выходе — роутер и фасад.

```ts
export type BookingModuleDeps = {
    bookings: BookingRepository;
    calendars: CalendarRepository;
    listing: ListingFacade;          // чужой фасад, а не порт
    payments: PaymentGateway;
    clock: Clock;
    uow: UnitOfWork;
    holdTtlHour: number;
};

export function createBookingModule(deps: BookingModuleDeps) {
    const useCases = bookingUseCases({ ...deps, listings: listingCatalog(deps.listing) });
    const facade: BookingFacade = {
        blockDates: useCases.blockDates,
        cancelFutureBookings: useCases.cancelFutureBookings,
    };
    return { router: bookingRouter(useCases), facade /* и запуск таймера удержаний */ };
}
```

Модуль не выбирает себе хранилище и не создаёт соседей: всё это ему передаёт composition root.

#### `index.ts` — точка входа

Реэкспорт того, что видно снаружи: фабрика модуля, тип фасада и его представлений, фабрики
хранилищ. Доменные классы и use cases не экспортируются.

```ts
export { createBookingModule } from './module.ts';
export type { BookingFacade } from './facade.ts';
export { inMemoryBookingPersistence } from './adapters/out/persistence/in_memory.ts';
export { postgresBookingPersistence } from './adapters/out/persistence/postgres.ts';
```

#### Как запрос проходит через модуль

`POST /bookings` → `router.ts` разбирает тело и берёт `Actor` → use case `requestBooking` →
порт `ListingCatalog` (через адаптер и фасад модуля `listing`) → `Booking.place` и
`Calendar.reserve` → репозитории сохраняют оба агрегата в одной транзакции → снимок брони уходит
в ответ. Ошибку на любом шаге переводит в HTTP-статус общий `errorHandler`.

### Общий код

- `src/shared/kernel` — базовый класс агрегата, идентификаторы, `Money`, даты, ошибки и общий
  язык (`PropertyKind`, `OfferType`). Не импортирует ничего, даже npm-пакеты.
- `src/shared/application` — порты `Clock`, `UnitOfWork`, `Logger` и `Actor`.
- `src/shared/infra` — конфиг, HTTP-обвязка, логгер, хранилища, заглушка платежей.
- `src/main` — composition root, выбор хранилища, запуск сервера и миграций.

### Правила зависимостей

Их проверяет dependency-cruiser (`.dependency-cruiser.cjs`), `npm run lint` падает при нарушении:

1. `domain` импортирует только свой `domain` и `shared/kernel`.
2. `application` импортирует свой `domain`, свой `application` и `shared/kernel`, `shared/application`.
3. Чужой модуль доступен только через его `index.ts`, и только из `adapters` или `module.ts`.
4. `shared` ничего не знает о модулях.
5. Циклов нет.

## Доменная модель

**Виды недвижимости.** `Property` один, различия пяти видов лежат в `PropertyDetails` —
размеченном объединении. Виды различаются данными, а не поведением, поэтому наследования нет.

**Допустимые сделки** (`listing/domain/offer.ts`):

| Вид | Продажа | Длительная аренда | Посуточно |
|---|---|---|---|
| Квартира, апартаменты | да | да | да |
| Дом, вилла | да | да | да |
| Земельный участок | да | да | нет |
| Гараж, машиноместо | да | да | нет |
| Коммерческая недвижимость | да | да | нет |

**Объявления.** У объекта может быть несколько объявлений сразу, но не больше одного незакрытого
на каждый вид сделки. Правило охватывает несколько агрегатов, поэтому его проверяет use case
`create_listing`; в PostgreSQL его дублирует частичный уникальный индекс.

**Кто управляет объявлением.** Владелец объекта или риелтор агентства, у которого есть
действующее поручение (`Mandate`) на этот объект и этот вид сделки. Поручение перестаёт
действовать при отзыве, по истечении срока и при смене владельца. Тот же человек отвечает на
заявки на бронь и ведёт сделку со стороны владельца.

**Посуточная аренда.** `Calendar` — занятые даты одного объявления. Он владеет главным
инвариантом: записи не пересекаются. Бронь начинается по политике объявления (`BookingPolicy`):

- `instant` — бронь сразу подтверждена и оплачена;
- `request` — даты удерживаются `HOLD_TTL_HOUR` часов, владелец подтверждает или отклоняет.
  Без ответа таймер переводит бронь в `expired` и освобождает даты.

Состояния брони: `requested` → `confirmed` | `rejected` | `expired`; `requested` | `confirmed` → `cancelled`.

**Сделка.** `Deal` один для покупки и аренды, различаются условия (`DealTerms`).
Состояния: `applied` → `terms_agreed` → `signed` → `closed`; до подписания любая сторона может выйти
(`cancelled` — заявитель, `rejected` — сторона владельца).

**Сценарии через несколько модулей** оркеструет use case модуля `deal` в одной транзакции:

- подписание аренды блокирует её срок в календаре посуточного объявления, приостанавливает это
  объявление и закрывает объявление о длительной аренде. Если на этот срок уже есть бронь,
  подписать нельзя;
- закрытие покупки закрывает все объявления объекта, отменяет будущие брони и меняет владельца.

## Хранение

Агрегат умеет превращаться в снимок (`toSnapshot`) и восстанавливаться из него (`restore`).
Репозиторий хранит снимок целиком: в `Map` или в колонке `jsonb`. Рядом в таблице лежат только
колонки, по которым ищут. Нормализовать таблицу можно позже, не трогая домен.

- **Оптимистичная блокировка.** У каждого агрегата есть `version`. Сохранение с устаревшей
  версией падает с `concurrent_modification`. Так две одновременные брони на одни даты не
  проходят обе: обе меняют один `Calendar`.
- **Транзакции.** Порт `UnitOfWork`. В PostgreSQL открытая транзакция лежит в
  `AsyncLocalStorage`, поэтому репозитории разных модулей попадают в неё сами.
- **Контрактные тесты.** Один набор ожиданий гоняется по обоим адаптерам
  (`calendar_repository.contract.spec.ts`), сквозные сценарии — тоже (`test/e2e.spec.ts`).

## Логи

Логи структурированные: одна запись — одна строка JSON в stdout с полями `time`, `level`, `message`
и полями из закрытого словаря `LogFields`. Порт `Logger` лежит в `shared/application`, реализация —
в `shared/infra/logging/logger.ts`.

Поля, общие для единицы работы, живут в `logContext` (`AsyncLocalStorage`). HTTP-запрос получает
`requestId` в `requestLogMiddleware`, а `accountId` — в `actorMiddleware`; тик таймера получает свой
`requestId` в `hold_expiry.ts`. Логгер подмешивает контекст в каждую запись сам.

На каждый запрос пишется одна запись `Request handled` с методом, шаблоном маршрута, статусом и
длительностью. Ошибки домена (4xx) отдельно не логируются; необработанная ошибка пишется уровнем
`error` со стеком, клиент получает только `internal_error`.

Логгер передаётся модулю зависимостью и только тому, которому есть что писать. Сейчас это `booking`.

## Известные упрощения

- In-memory `UnitOfWork` не откатывает изменения. Use cases выполняют шаги, которые могут упасть,
  первыми, но атомарность гарантирует только PostgreSQL.
- Типы таблиц всех модулей описаны в одном файле `shared/infra/persistence/postgres/database.ts`,
  миграции — в соседнем. Для раздельных схем их нужно разнести по модулям.
- Аутентификация — заглушка: заголовок `X-Account-Id`. Меняется один middleware.
- Платежи — `FakePaymentGateway`. Списание идёт внутри транзакции, возвратов при отмене нет.
- Use cases возвращают снимки агрегатов как DTO. Отдельных read-моделей нет.
- Поиск объявлений — три фильтра без пагинации.
- Контрактный тест написан только для `CalendarRepository`.

## Куда расти

- Доменные события и outbox вместо синхронных вызовов из `deal` в `listing` и `booking`.
- Отдельные read-модели для поиска.
- Настоящая аутентификация и платёжный провайдер за существующими портами.

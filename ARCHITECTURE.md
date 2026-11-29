# Архитектура

Прототип платформы недвижимости: объявления о продаже и аренде, посуточное бронирование,
сделки покупки и длительной аренды. Цель — показать DDD на Node.js без фреймворка.

## Основные решения

| Решение | Что это значит |
|---|---|
| Модульный монолит | Один процесс, одна база. Каждый bounded context — папка в `src/modules`. |
| Гексагональные слои | `domain` ← `application` ← `adapters`. Зависимости идут только внутрь. |
| Без фреймворка | Express 5 — входной адаптер. Модули собирает руками `src/main/composition_root.ts`. |
| Фасады и доменные события | Спросить соседа — через его фасад. Сообщить о случившемся — событием: на него подписывается тот, кого оно касается. Шина синхронная, в процессе; outbox нет. |
| Read-модель там, где она нужна | Поиск объявлений читает отдельную таблицу, которую обновляют подписчики на события объявления. Остальные чтения идут через агрегаты; шин команд и запросов нет. |
| База за портами | Два набора адаптеров: in-memory и PostgreSQL (Kysely). Домен не знает, какой включён. |

## Контексты

| Модуль | Отвечает за | Агрегаты | Зависит от |
|---|---|---|---|
| `identity` | Аккаунты | `Account` | — |
| `property` | Объект недвижимости и его владелец | `Property` | события `deal` |
| `agency` | Агентства, риелторы, поручения владельцев | `Agency`, `Mandate` | `property` |
| `listing` | Предложение: продажа, длительная или посуточная аренда; поиск | `Listing` | `property`, `agency`, события `deal` и `booking` |
| `booking` | Посуточная аренда: занятые даты и брони | `Calendar`, `Booking` | `listing`, события `deal` |
| `deal` | Покупка и длительная аренда от заявки до закрытия | `Deal` | `listing` |

Граф зависимостей ацикличен. Порядок сборки модулей в composition root повторяет его.

«События `deal`» и «события `booking`» — зависимость от контракта, а не от модуля: подписчик импортирует типы событий из
`<module>/events.ts` и ничего больше. Поэтому `listing` реагирует на сделки, хотя `deal` сам зависит от
`listing`, и цикла нет.

## Структура модуля

```
src/modules/<context>/
  domain/                 агрегаты, value objects, политики
  application/
    ports.ts              выходные порты и контекст use cases
    use_cases/            один сценарий — один файл
    index.ts              набор use cases модуля
  adapters/
    in/http/              Express-роутер, zod-схемы
    in/scheduler/         таймеры
    in/events/            подписки на события других модулей
    out/persistence/      in_memory.ts и postgres.ts
    out/listing_catalog.ts  адаптер к фасаду другого модуля
  facade.ts               что модуль обещает другим модулям (есть не у всех)
  events.ts               какие события модуль объявляет (есть не у всех)
  module.ts               фабрика: порты на входе, роутер и фасад на выходе
  index.ts                точка входа для импорта снаружи
```

Снаружи модуля можно импортировать только `index.ts` и `events.ts`.

### Файлы модуля

Каждый модуль собран из одних и тех же файлов. Ниже — роль каждого и его форма на примере `booking`.

#### `domain/` — модель

Агрегаты, value objects, политики и доменные сервисы. Здесь живут все правила предметной области:
и те, что видны по одному агрегату, и те, что охватывают несколько. Слой не знает ни о базе, ни о
HTTP, ни о других модулях.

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

Правило, которое нельзя проверить по одному агрегату, живёт в **доменном сервисе** — чистой функции
в `domain/`, которая получает уже загруженные агрегаты:

```ts
/** A stay lives in two aggregates: the guest's Booking and the Calendar of the listing. */
export function reserveStay(input: { listing; guestId; range; policy; calendar; now }): Booking {
    const booking = Booking.place({ /* ... */ });      // правила одного агрегата — внутри него
    input.calendar.reserve({ ref: booking.id /* ... */ }, input.now);
    return booking;
}
```

- Сервис ничего не загружает и не сохраняет: у него нет портов. Агрегаты ему передаёт use case, он
  же сохраняет то, что сервис изменил или вернул.
- Сервис не дублирует правила агрегатов, а вызывает их методы. Его собственное знание — как
  агрегаты связаны между собой.
- Файл назван по понятию предметной области, а не словом «service»:

| Модуль | Файл | Что знает |
|---|---|---|
| `booking` | `domain/stay.ts` | Бронь и её даты в календаре меняются только вместе |
| `listing` | `domain/portfolio.ts` | Одно открытое объявление каждого вида на объект; какие объявления уходят с рынка при аренде и продаже |
| `deal` | `domain/negotiation.ts` | Какие условия следуют из объявления; объявление достаётся одной сделке |
| `agency` | `domain/representation.ts` | Кто действует от имени владельца: поручение плюс состав агентства |

Подробно — как выбрать место для правила, разбор каждого сервиса, ограничения — в
[docs/domain-services.md](./docs/domain-services.md).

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
            // 2. проверить права
            // 3. вызвать метод агрегата или доменный сервис
            // 4. сохранить и вернуть снимок
        });
```

- Первый параметр — `Actor`, если действие совершает пользователь. У системных сценариев
  (`expireStaleHolds`, `blockDates`) его нет.
- Use case не содержит правил предметной области: правило одного агрегата он вызывает методом,
  правило нескольких — доменным сервисом. Его дело — загрузить, вызвать, сохранить, опубликовать.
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
- `events/` — то же для события другого модуля: функция `subscribeToDealEvents(events, useCases)`
  подписывается на шине и переводит событие во входные данные своего use case.

#### `adapters/out/` — кто реализует порты

- `persistence/in_memory.ts` и `persistence/postgres.ts` — по фабрике на файл:
  `inMemoryBookingPersistence(db)` и `postgresBookingPersistence(pg)`. Обе возвращают один и тот же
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
export type PropertyFacade = {
    findProperty(id: PropertyId): Promise<PropertyView | null>;
};
```

Фасад — для вопросов: «есть ли такой объект», «может ли этот аккаунт управлять объявлением».
Модуль, которого никто ни о чём не спрашивает (`booking`, `deal`), фасада не имеет.

#### `events.ts` — что модуль объявляет

Только типы событий, реэкспорт из `domain/events.ts`. Событие — свершившийся факт в прошедшем
времени и простые данные:

```ts
export type DealSigned = {
    readonly type: 'deal.signed';
    readonly dealId: DealId;
    readonly listingId: ListingId;
    readonly propertyId: PropertyId;
    readonly lease: DateRange | null;
};
```

Событие записывает агрегат в том же методе, который меняет состояние (`this.record(event)`).
Use case после сохранения публикует записанное: `await ctx.events.publish(deal.pullEvents())`.
Модуль не знает, кто подписан и подписан ли кто-нибудь.

#### `module.ts` — фабрика модуля

Единственное место, где модуль собирается целиком. На входе — репозитории, фасады других модулей,
шина событий и общие порты; на выходе — роутер и, если он есть, фасад.

```ts
export type BookingModuleDeps = {
    bookings: BookingRepository;
    calendars: CalendarRepository;
    listing: ListingFacade;          // чужой фасад, а не порт
    payments: PaymentGateway;
    events: EventSubscriber;         // шина: модуль подписывается на чужие события
    clock: Clock;
    uow: UnitOfWork;
    holdTtlHour: number;
    logger: Logger;
};

export function createBookingModule({ logger, events, listing, ...deps }: BookingModuleDeps) {
    const useCases = bookingUseCases({ ...deps, listings: listingCatalog(listing) });
    subscribeToDealEvents(events, useCases, logger);
    return { router: bookingRouter(useCases) /* и запуск таймера удержаний */ };
}
```

Модуль с фасадом (`property`, `agency`, `listing`) собирает его здесь же из своих use cases и
возвращает рядом с роутером.

Модуль не выбирает себе хранилище и не создаёт соседей: всё это ему передаёт composition root.

#### `index.ts` — точка входа

Реэкспорт того, что видно снаружи: фабрика модуля, тип фасада и его представлений (если фасад
есть), фабрики хранилищ. Доменные классы и use cases не экспортируются.

```ts
export { createBookingModule } from './module.ts';
export { inMemoryBookingPersistence } from './adapters/out/persistence/in_memory.ts';
export { postgresBookingPersistence } from './adapters/out/persistence/postgres.ts';
```

#### Как запрос проходит через модуль

`POST /bookings` → `router.ts` разбирает тело и берёт `Actor` → use case `requestBooking` →
порт `ListingCatalog` (через адаптер и фасад модуля `listing`) → `Booking.place` и
`Calendar.reserve` → репозитории сохраняют оба агрегата в одной транзакции → снимок брони уходит
в ответ. Ошибку на любом шаге переводит в HTTP-статус общий `errorHandler`.

Запрос, который задевает другие модули: `POST /deals/:id/sign` → use case `signDeal` → `Deal.sign`
записывает `deal.signed` → сделка сохранена → `ctx.events.publish` → подписки в `adapters/in/events/`
модулей `listing` и `booking` вызывают свои use cases в той же транзакции.

### Общий код

- `src/shared/kernel` — базовый класс агрегата, тип `DomainEvent`, идентификаторы, `Money`, даты, ошибки и общий
  язык (`PropertyKind`, `OfferType`). Не импортирует ничего, даже npm-пакеты.
- `src/shared/application` — порты `Clock`, `UnitOfWork`, `EventPublisher`, `EventSubscriber`,
  `Logger` и `Actor`.
- `src/shared/infra` — конфиг, HTTP-обвязка, логгер, шина событий, хранилища, заглушка платежей.
- `src/main` — composition root, выбор хранилища, запуск сервера и миграций.

### Правила зависимостей

Их проверяет dependency-cruiser (`.dependency-cruiser.cjs`), `npm run lint` падает при нарушении:

1. `domain` импортирует только свой `domain` и `shared/kernel`.
2. `application` импортирует свой `domain`, свой `application` и `shared/kernel`, `shared/application`.
3. Чужой модуль доступен только через его `index.ts` или `events.ts`, и только из `adapters` или
   `module.ts`.
4. `events.ts` импортирует только `domain` своего модуля.
5. `shared` ничего не знает о модулях.
6. Циклов нет.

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
на каждый вид сделки. Правило охватывает несколько агрегатов, поэтому его проверяет доменный
сервис `assertOfferIsUnique` (`listing/domain/portfolio.ts`); в PostgreSQL его дублирует частичный уникальный индекс.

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

**Сценарии через несколько модулей** идут через события сделки. `Deal` записывает `deal.signed` и
`deal.closed`, а что из этого следует, решает каждый контекст сам:

| Событие | `listing` | `booking` | `property` |
|---|---|---|---|
| `deal.signed`, аренда | закрывает сданное объявление, приостанавливает посуточные | блокирует срок аренды в календарях; при брони на этот срок — отказ | — |
| `deal.closed`, покупка | закрывает все объявления объекта | отменяет будущие брони | меняет владельца |

На подписание покупки и закрытие аренды никто не реагирует.

Кроме них `Listing` объявляет `listing.published`, `listing.suspended` и `listing.closed`, а
`Calendar` — `booking.dates_taken` и `booking.dates_released`. На эти события подписан `listing`: по
ним он ведёт read-модель поиска.

## Read-модель поиска

`GET /listings` не загружает агрегаты. Он читает `ListingCard` — строку, собранную под список
результатов: объявление, его главная цена и адрес объекта из модуля `property`.

- **Что в ней лежит.** Только опубликованные объявления. Черновик, приостановленное и закрытое
  объявление в поиске отсутствуют как строки, а не отфильтровываются запросом.
- **Кто её обновляет.** `Listing` записывает `listing.published`, `listing.suspended` и
  `listing.closed`. Модуль `listing` сам подписан на свои события (`adapters/in/events/`): публикация
  кладёт карточку (`showInSearch`), остальные два события её убирают (`hideFromSearch`).
- **Согласованность.** Подписчик работает в той же транзакции, что и смена статуса, поэтому поиск
  не отстаёт от объявлений.
- **Порт и адаптеры.** `ListingSearchIndex` в `listing/application/ports.ts`; в памяти — таблица
  `InMemoryTable`, в PostgreSQL — `listing_search` с обычными колонками и индексами.
- **Производные данные.** Модель можно удалить и собрать заново из объявлений и объектов; миграция
  `002_listing_search` так её и наполняет.

- **Свободные даты.** Вторая часть модели — занятые даты каждого объявления. `Calendar` модуля
  `booking` записывает `booking.dates_taken` и `booking.dates_released`, `listing` подписан на них.
  Занятые даты хранятся и у неопубликованных объявлений: приостановленное сохраняет свои брони.

Запрос принимает `offer_type`, `property_kind`, `max_price`, `city`, `available_from` с
`available_to`, `limit` (до 100) и `offset`, отдаёт `{ items, total }`, дешёвые первыми. С датами
возвращаются только посуточные объявления, свободные на все ночи диапазона.

Подробный разбор — зачем модель, путь запроса, хранение, миграция, ограничения и как её менять — в
[docs/search-read-model.md](./docs/search-read-model.md).

Адрес копируется в карточку в момент публикации. Сейчас у объекта нет операции смены адреса; когда
появится, ей понадобится событие `property`, на которое подпишется `listing`.

## События

Событие — факт, который агрегат записал, меняя состояние. Use case публикует его после сохранения,
шина (`shared/infra/events/in_process_event_bus.ts`) сразу вызывает подписчиков по очереди.

- **Одна транзакция.** Подписчики выполняются до возврата из `publish` и в той же единице работы,
  что и причина. Всё фиксируется вместе или не фиксируется вовсе.
- **Подписчик может отказать.** Его ошибка — ошибка всей операции. Так бронь гостя не даёт
  подписать аренду: `booking` бросает `dates_unavailable`, подписание откатывается, клиент получает 409.
- **Порядок подписчиков не важен.** Подписчики одного события не зависят от результата друг друга:
  каждый читает только свои данные и данные события.
- **Причина не знает о следствиях.** `deal` не импортирует `booking` и `property`; новая реакция на
  сделку добавляется подписчиком, без правок в `deal`.

Что из этого следует: реакции синхронные, поэтому медленный подписчик замедляет запрос, а доставки
«после фиксации» и повторов нет. Для уведомлений и вызовов внешних систем нужен outbox.

## Хранение

Агрегат умеет превращаться в снимок (`toSnapshot`) и восстанавливаться из него (`restore`).
Репозиторий хранит снимок целиком: в `Map` или в колонке `jsonb`. Рядом в таблице лежат только
колонки, по которым ищут. Нормализовать таблицу можно позже, не трогая домен.

- **Оптимистичная блокировка.** У каждого агрегата есть `version`. Сохранение с устаревшей
  версией падает с `concurrent_modification`. Так две одновременные брони на одни даты не
  проходят обе: обе меняют один `Calendar`.
- **Транзакции.** Порт `UnitOfWork`. В PostgreSQL открытая транзакция лежит в
  `AsyncLocalStorage`, поэтому репозитории разных модулей попадают в неё сами. В памяти
  `InMemoryDatabase` при ошибке возвращает все таблицы в состояние до начала и выполняет
  транзакции по одной.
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

- Шина событий синхронная и живёт в памяти процесса: нет outbox, повторов и доставки в другой
  процесс.
- В памяти транзакции выполняются по одной, а запись вне `uow.run` в откат не попадает. Для тестов
  и разработки этого достаточно, уровни изоляции PostgreSQL это не воспроизводит.
- Типы таблиц всех модулей описаны в одном файле `shared/infra/persistence/postgres/database.ts`,
  миграции — в соседнем. Для раздельных схем их нужно разнести по модулям.
- Аутентификация — заглушка: заголовок `X-Account-Id`. Меняется один middleware.
- Платежи — `FakePaymentGateway`. Списание идёт внутри транзакции, возвратов при отмене нет.
- Кроме поиска объявлений, use cases возвращают снимки агрегатов как DTO.
- Просроченное удержание занимает даты в поиске, пока его не уберёт таймер (`HOLD_SWEEP_SEC`).
- Команды пересборки read-модели нет: её наполняет миграция, дальше — события.
- Контрактный тест написан только для `CalendarRepository`.

## Куда расти

- Outbox и асинхронные подписчики для реакций, которым не нужна общая транзакция: уведомления,
  внешние системы.
- Настоящая аутентификация и платёжный провайдер за существующими портами.

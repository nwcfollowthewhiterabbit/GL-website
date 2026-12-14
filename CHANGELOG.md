# Журнал изменений

## 2026-12-14 — Уточнения по ценам и каталогам

[Выпуск и результаты проверки](docs/08-operations/releases/2026-12-14-prices-availability-and-catalogues.md).

Розничные цены из Standard Selling обновляются из ERP. Для товаров без цены доступен запрос предложения. Для 120 позиций Cookware допустима карточка без описания. Каталоги сгруппированы по категориям с указанием бренда и кнопками из ERP.

## 2026-12-13 — Доступный ассортимент и коммерческие цены

Фильтр пяти складов, персональные цены с НДС для назначенных прайсов, заявки на торговый доступ через продажи, ссылки WhatsApp, брендовые PDF, связанные товары в корзине, привязка Mattresses и мобильные баннеры без обязательного параметра ширины. К Google Ads добавлены события Meta на основном сайте.

## 2026-12-12 — Единое название корзины

[Выпуск и результаты проверки](docs/08-operations/releases/2026-12-12-storefront-cart.md).

Корзина называется **Cart** во всех пользовательских текстах: шапке, кнопках добавления, панели корзины, кабинете, подсказках, политиках и сообщениях об ошибках. Инструкция использует те же названия. Товарные названия со словом Basket, сохранённые корзины и существующие ссылки не меняются.

## 2026-12-12 — Обратная связь по каталогу

[Выпуск и результаты проверки](docs/08-operations/releases/2026-12-12-storefront-feedback.md).

Поиск учитывает Brand из ERP, в том числе в сохранённом каталоге браузера. Для действующих ERP-баннеров сайт подбирает мобильные изображения шириной 480 или 960 px, сохраняя весь рисунок. При переключении текущий кадр с подписью остаётся виден до готовности следующего изображения. На основной публичной витрине добавлен Google Ads для нажатия телефонной ссылки и подтверждённой заявки, с защитой от повторной регистрации одной заявки. На тестовых адресах реклама отключена. Правила цен, публикации каталога, складов и карточной оплаты этим выпуском не меняются.

## 2026-12-11 — Первый показ каталога

При прямом открытии каталога браузер получает оформление первых карточек и меню отделов вместе с HTML. Полная таблица стилей загружается параллельно для интерактивного каталога. При порционной передаче HTML рамки карточек со встроенными миниатюрами появляются по мере получения фотографий.

## 2026-12-11 — Фотографии при прокрутке каталога

Каталог включает готовые миниатюры товаров текущей страницы в HTML. С первой выдачей сайт начинает подготовку фотографий следующей страницы с теми же фильтрами и сортировкой. Для первых карточек каталог быстро подготавливает небольшие WebP из файлов своего ERP. Миниатюры сохраняют прозрачность и остаются на экране, пока браузер декодирует полноразмерные изображения. При мобильной прокрутке браузер заранее загружает ближайшее фото поставщика, для которого доступен только оригинал. Недоступный поставщик оставляет отдельный канал для файлов ERP. После выбора страницы прокрутка и клавиатурный фокус переходят к её первым товарам.

## 2026-12-11 — Первая фотография в каталоге

Карточка первого товара может показать его фотографию уже в первом HTML. Браузер сохраняет её на экране, пока изображение большего размера загружается и декодируется. Выбор другого отдела использует фотографию его первого предложения. Сайт готовит миниатюры для обновлённых товаров в фоне.

## 2026-12-11 — Первый переход по отделам каталога

Ссылки на отделы доступны внутри каталога с первым HTML. В шапке остаются Brands, Service, Account и Contact. На небольших экранах эти ссылки открываются кнопкой Menu. Первые 12 опубликованных предложений каждого отдела приходят из одного актуального снимка с единицами продажи. Посетитель может сразу переключать отделы, пока браузер загружает остальной каталог.

## 2026-12-11 — Поиск по загруженному каталогу

Строка поиска и подсказки используют опубликованные предложения из загруженного каталога. Поддерживаются названия, полные и частичные SKU и выбор единицы продажи. Для прежнего кода доступна отдельная ссылка на историческую карточку.

## 2026-12-11 — Фильтры отделов каталога

Пункты отделов сохраняют своё положение при выборе. Подкатегории открываются под списком отделов. Сервер и браузер используют общие правила выбора отдела, группы и страницы по URL. Счётчики показывают доступные в каталоге предложения по единицам продажи. Браузер фильтрует, сортирует и листает загруженный каталог локально и получает новую версию при изменении опубликованных данных.

## 2026-12-11 — Переход между разделами коммерческого каталога

При открытии каталога сайт включает первые доступные предложения выбранного раздела в HTML. При смене раздела, фильтра или страницы предыдущие карточки остаются видны до получения новой выдачи. Ссылки сохраняют поиск, сортировку и номер страницы. Баннер в каталоге расположен под товарами.

## 2026-12-11 — Подборка и каталог мебели

Первые фотографии мебели и небольшие фотографии избранных товаров из ERP приходят вместе с данными карточек. Полный список мебели доступен через поиск и кнопку Show more. Загрузка шрифтов и настроек темы больше не задерживает запуск приложения. В Safari и Chrome главная, общий каталог и каталог мебели используют ранний запрос списка товаров.

## 2026-12-11 — Фотографии товаров

Витрина запрашивает у ERP фотографии под размер карточки. На странице товара загрузка основного снимка начинается при получении HTML. Для фотографий дальше по странице браузер может отложить загрузку.

## 2026-12-11 — Сопутствующие товары из ERP

Страница товара и предпросмотр показывают подходящие дополнения по связям ERP. У разных фасовок одного артикула общая подборка. При отсутствии опубликованных дополнений секция скрывается.

## 2026-12-11 — Сортировка общего каталога по частоте покупок

В All products выше отображаются товары из большего числа проведённых счетов за последние 90 полных дней по времени Фиджи. Менеджеры по-прежнему выбирают товары для главной и задают их порядок в ERP. Если сотрудники очистят подборку, общая команда подготовки контента сохранит её пустой.

## 2026-12-11 — Выкладка главной страницы

Сразу под баннером появились четыре места для товаров, выбранных в ERP. Отдельная ссылка ведёт в коллекцию деревянной мебели под заказ.

## 2026-12-11 — Одновременные заявки

При конфликте нумерации предложений в ERP витрина повторяет попытку автоматически. Перед каждой попыткой она проверяет, создано ли предложение с тем же номером заявки. Если браузер блокирует локальное хранилище, открытая страница также сохраняет номер заявки для повторной отправки.

## 2026-12-11 — Регистрация по общему адресу

Если подтверждённый адрес связан с несколькими покупателями ERP, витрина создаёт отдельный профиль для новых заявок. Восстановление пароля сохраняет эту привязку.

## 2026-12-10 — Остаток с учётом резервов ERP

После [обновления витрины](docs/08-operations/releases/2026-12-10-stock-reservation.md) каталог и проверка заявки используют единый расчёт свободного количества на одном складе. Учтены резервы всех каналов и кратность упаковки. Подтверждение заказа и фактическое резервирование остаются в ERP.

## 2026-12-10 — Подтверждение заказа и доставка на Фиджи

Уточнены согласие по телефону, подтверждение даты и разные моменты резерва. Корзина запрашивает подтверждение доставки или получения на Фиджи. Сервер отклоняет новые заявки без подтверждения или с явно указанной другой страной. Сохранён повтор уже принятой заявки. Проверка свободного адреса, наличие, резерв и разрешение выдачи остаются за сотрудниками.

## 2026-12-10 — Возвраты и оплата по согласованному предложению

Разделены добровольный возврат и проблемы с поставкой. Уточнены срок обращения, перевозка, расчёт удержания и срок отправки денег. До заказа продажи согласуют сумму в FJD, способ и сроки оплаты. Приём карт остаётся выключенным. Добавлены проверки текста в начальном HTML.

## 2026-12-10 — Результаты проверки IPG

[Выпуск](docs/08-operations/releases/2026-12-10-windcave-preview.md) содержит ссылки на повторные проверки. Для сопровождения добавлены сверка страниц и скриптов с независимой сборкой и проверка настроек и прав ERP без записи. Публичная витрина остаётся в режиме заявок.

## 2026-12-10 — Реквизиты продавца и подготовка оплаты счёта

Карточки товаров показывают знаки и единицы из HTML-описаний обычным текстом. Уточнено, что продажи проверяют упаковку и минимальное количество. Добавлены полное имя и номер компании отдельно от TIN. Убрано устаревшее стандартное обещание аванса. Реализованы условный переход к Windcave из личного счёта, проверка результата, обработка уведомлений GET и защита повторной проводки. Доступность онлайн-оплаты по умолчанию выключена. [Решение и обработка ошибок](docs/05-decisions/ADR-0004-windcave-invoice.md).

## 2026-12-10 — Проверка Westpac

Собрали [требования банка](docs/07-quality/westpac-windcave-readiness.md), основания решений и шаблон испытаний. Добавили проверку публичных страниц testing без отправки заявок. Уточнили границы готовой серверной части, недостающие экраны и статус прежних условий продаж. Режим работы сайта не менялся.

## 2026-12-10 — Восемь уточнённых моделей и базовые ставки мебели

Подборка содержит 396 моделей. В заявке видны вопросы по исполнению. Черновик использует применимую ставку ERP в единице товара независимо от длины обычного описания. Продажи проверяют цену, упаковку и доплаты перед выпуском. [Правила](docs/05-decisions/ADR-0003-wood-quotation.md).

[Проверка выпуска и порядок отката](docs/08-operations/releases/2026-12-10-wooden-furniture.md).

## 2026-12-08 — Деревянная мебель

Добавлены раздел с фильтрами, галерея, выбор исполнения и передача параметров в черновик ERP. [Границы публикации](docs/05-decisions/ADR-0003-wood-quotation.md). [Проверенный выпуск](docs/08-operations/releases/2026-12-08-wooden-furniture.md).

## 2026-12-08 — Память при одновременных запросах каталога

API ограничивает число параллельных расчётов каталога, объединяет совпадающие публичные запросы до получения результата и освобождает простаивающие соединения. Фильтры обходятся без полного отчёта о ценах. При оформлении заявки ERP пересчитывает цены и остатки только для выбранных артикулов. [Контроль и пределы](docs/08-operations/observability.md). [Выпуск](docs/08-operations/releases/2026-12-08-catalog-memory.md).

## 2026-12-08 — Личная история покупателя

Кабинет проверяет принадлежность каждого документа до выдачи списка, строк и подготовки оплаты. Для нескольких сотрудников одного клиента история разделена. Прокси файлов выдаёт только опубликованные фотографии товаров. [Правила](docs/04-architecture/access-control.md). [Выпуск](docs/08-operations/releases/2026-12-08-personal-history.md).

## 2026-12-08 — Предварительная проверка Westpac и кабинет

- Пять страниц условий доступны в исходном HTML. В корзине есть ссылки на расчёт суммы и обработку данных. Онлайн-оплата остаётся отключённой.
- Кабинет использует валюту документа и отдельную валюту долга, скрывает внутренние черновики заказов и счетов и очищает историю при отказе сессии. Черновик заявки остаётся доступен без цен.
- [Этапы запуска и приёмка](docs/02-processes/storefront-rollout.md).

## 2026-11-18 — фото и навигация тестовой витрины

- Восстановлены публичные фотографии. Меню на телефоне открывает все отделы, ссылки из кабинета ведут к нужной секции каталога. [Запись выпуска](docs/08-operations/releases/2026-11-18-public-photos-and-navigation.md).

## 2026-11-18 — каталог и корзина без цен

- Тестовый сайт показывает упаковки и количество из ERP. Цены скрыты до выпуска котировки. [Проверка заявок](docs/08-operations/releases/2026-11-18-catalog-without-prices.md).

## 2026-11-18 — сверка товаров с ERP и прежним каталогом

- Точный поиск учитывает прежние артикулы и товары с запросом в отдел продаж. Для подтверждённых позиций каталог использует проверенные единицы, характеристики и фотографии ERP. Старые ссылки с общим артикулом или без артикула сохраняют идентификатор карточки.

## 2026-11-18 — приёмка исправлений на тестовом домене

- Оптимизированы загрузка каталога и поиск товара. Восстановлены постоянные переходы из старого каталога и динамическая карта сайта. Результат приёмки закреплён в [журнале релиза](docs/08-operations/releases/2026-11-18-storefront-packs-quotation.md).

## 2026-11-18 — Загрузка каталога

- Для карточки и поиска ERP ограничивает исходную выборку товаров перед расчётом цен и упаковок. Общие данные страницы повторно используются в пределах 15 секунд для товаров и 60 секунд для групп и статистики. При создании котировки ERP проверяет актуальные условия заново.

## 2026-11-18 — customer browser privacy

- Revoke the signed-out browser session on the server. Purge legacy contact drafts, keep new contact details in page memory, and preserve quote retries using a digest. Update patched API dependencies and isolate build tooling.

## 2026-11-18 — Storefront presentation and quotation terms

- Preserved complete campaign artwork on small screens and added readable linked captions, compact images and the site icon.
- Restored saved baskets after server-rendered pages load, preserving quantities without hydration errors.
- Corrected tablet filters, keyboard access to the product preview and the account-loading state.
- Updated customer-facing terms, payment information and privacy copy for the current sales-reviewed quotation process.

## 2026-11-18 — Упаковки каталога и котировки

- Сохранены продажная упаковка и цена на всём пути до строк ERP. Разные упаковки одного SKU остаются отдельными строками при любом порядке добавления.
- Старые корзины сохраняют количество и запрашивают явный выбор, если упаковку нельзя восстановить однозначно.

## 2026-11-17 — Customer quotation release

- Added email-first registration and single-use password recovery with throttling.
- Bound quotation submission to the signed-in customer and rejected invalid/partial carts.
- Added paged account history and preserved the basket during sign-in/registration.
- Replaced checkout/payment promises with quotation review; online payment remains disabled.
- Added additive challenge schema and isolated outbox validation; production delivery uses the existing Sales Team sender.
- Deployed code `88bdf5d` on the testing hostname with production ERP; public account/quote/order browser checks passed.
- Verified one authorized Inbox delivery and repaired provider-confirmed SendGrid DNS records; the original arrival authentication result remains historical.
- Recorded source, stage, production and cleanup evidence in [the release record](docs/08-operations/releases/2026-11-17-customer-quotation-release.md).

## 2026-11-17 — Testing website on production ERP and isolated v16 testing

- Published the new ERP-backed website only on the testing domain, with noindex and payments disabled.
- Restored the main OpenCart domain after a temporary cutover, following the owner’s scope correction.
- Preserved the old website content in a separately installed v16 ERP app and refreshed testing from production.
- Recorded immutable artifacts, role/permission checks, controlled canary cleanup, route rollback and retained legacy environments.
- Corrected the private API alias and disabled notification mail only for the reserved integration account.
- Documented that legacy runtime adapters still target the retained old testing stack.

## 2026-11-17 — Production website profile

- Added explicit public-origin/indexing build settings; robots, sitemap, editorial
  canonical metadata and nginx indexing headers now use the same profile.
  Testing remains non-indexed by default.
- Parameterized smoke checks for either the testing or production profile.
- Replaced testing-stage checkout wording with the active sales-confirmation flow.
- Product preview closes when adding an item so the basket is immediately usable.
- Successful order requests now describe sales confirmation without checkout rollout details.
- Quotation dates now follow the configured ERP timezone (Pacific/Fiji default),
  including the UTC-day boundary. Invalid SKU and repeated quote requests no
  longer create an unused Customer before returning their result.


Значимые изменения описываются через пользовательский или эксплуатационный
результат.

## Unreleased

### Added

- Переключатель светлой и темной темы с учетом системной настройки и
  сохранением выбора пользователя.
- Инженерная основа проекта: каноническая документация, repository contract,
  security checks, runtime adapter contracts и CI.
- Личный кабинет клиента с входом по email и паролю и документами ERPNext.
- Подготовленный серверный адаптер Windcave Hosted Payment Page.
- Управляемый lifecycle customer access: password reset, enable/disable и отзыв
  ранее выданных сессий.
- Диагностика источников storefront content и policy для ERP/static fallback.
- Contract tests для customer isolation, quote idempotency и Windcave
  notification verification.
- Website-only backup/restore/deploy и четыре runtime validation adapters с
  machine-readable evidence.
- Versioned website schema migrations для credentials и payment events.
- Идемпотентный Windcave callback -> ERPNext Payment Entry orchestration,
  остающийся disabled до полной UAT configuration.
- Prometheus-compatible metrics, structured logs и webhook-capable runtime
  monitor.
- Изолированный ERPNext v16 compatibility stand и минимальный
  `greenleaf_website` app с website DocTypes, fixtures и synthetic runtime
  contracts.
- Воспроизводимый изолированный rehearsal stack для миграции SQL-копии
  production ERP с v14 через v15 на v16.

### Changed

- Блок загрузки прайс-листов и каталогов скрыт с витрины вместе со ссылками
  в навигации; ERPNext-модель оставлена для возможного возврата раздела.
- Кнопка меню в верхней панели заменена прямым входом в личный кабинет.
- Страница личного кабинета отделена от витринных промоблоков и каталога.
- Account state и storefront content loading вынесены из `App.tsx` в отдельные
  hooks; account/payment CSS разделен по модулям.
- CI проверяет Python-контракт репозитория, TypeScript, account/payment tests и
  production build.
- Quote pricing теперь всегда берется из опубликованной ERP price list; цены,
  hidden products и произвольные price lists из public request не принимаются.
- Website runtime использует non-root/read-only containers и отдельного
  least-privilege ERP database user. Сайт больше не изменяет системные
  ERPNext User, Role и Contact tables.
- Public API errors больше не раскрывают внутренние database/runtime messages;
  catalog и file proxy получили rate и resource limits.
- Catalog и customer account SQL совместимы с ERPNext v14/v16; backend-created
  Customer может получить website password без отдельного Frappe Website User.
- Runtime contracts используют фактическую ERP price-list rate, а storefront
  smoke различает ERP content и явно объявленный degraded fallback.
- API secret интеграционного пользователя сохраняется через encrypted-password
  API Frappe, совместимый с v16.

### Known limitations

- Windcave остается выключенным до получения UAT credentials и подтверждения
  Sales Invoice/payment account mapping.
- Внешний alert recipient и controlled restore drill требуют operations
  configuration/evidence.
- Самостоятельная регистрация клиента пока не реализована.
- Перенос website-layer на чистый ERPNext v16 и миграция SQL-копии production
  v14 до v16 проверены; business UAT и cutover остаются release gates.

## ERP overlay preservation — 2026-11-17

- Added read-only export/plan and compare-and-swap import for website-owned content
  and explicit Item/Item Group website values; existing differing records fail closed.
- Recorded two evidence-based menu reference corrections without changing ERP groups.
- Website Control Center now uses per-site public/internal URLs and a server-only
  System Manager proxy for customer access; no testing URL or admin token in browser.

## Quote request replay isolation — 2026-11-17

- Request IDs use exact indexed matching and an exact legacy first-line marker;
  underscores and prefixes no longer match unrelated quotations.
- Replays are bound to the normalized customer and request payload. Conflicting
  reuse fails without disclosing another quotation or creating a Customer.
- In-flight payload checks and a database advisory lock protect repeats across
  API processes; the lock connection is separate from the catalog read pool.

- Public JSON parsing now rejects compressed request bodies before inflation; plain browser/API JSON remains accepted.

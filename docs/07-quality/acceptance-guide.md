# Руководство по приемке

## Baseline

- Environment: `https://testing.greenleafpacific.com`
- Viewports: 390px mobile и 1440px desktop
- Roles: anonymous и synthetic Customer
- Runtime: exact commit from `main`

## Catalog and basket

In **All products**, verify the initial **Most purchased** order across the first two pages against the ERP purchase frequencies. Products without purchases remain visible below positive counts. Check a name sort, a department, an exact SKU search, and the homepage selection after switching.

1. Catalog routes load without overflow or broken primary images.
2. Search/filter returns ERP-backed products.
3. Basket validates required customer fields and SKU lines.
4. Successful request returns one ERP Quotation reference.
5. Repeat with the same idempotency marker does not create a duplicate.
6. On the homepage, compare the four links beneath the banner to the ordered ERP selections. Open a product and confirm its selling unit, then open the separate made-to-order furniture collection. An empty selection leaves the collection link available. The catalog and search retain their ordinary layout.

## Customer account

1. Email-first registration creates no Customer/credential before mailbox proof.
2. Wrong password returns a generic failure.
3. Correct Customer sees only linked orders, quotations and invoices.
4. Direct request for another Customer document is denied.
5. Logout removes account access.
6. Verification/reset links expire, work once and never leak through logs/referrers.
7. Existing credentials cannot be overwritten by registration; disabled accounts
   cannot be restored by password reset. Reset invalidates old sessions.
8. Page through older orders, quotes and invoices; direct foreign-document requests fail.
9. Anonymous cart survives sign-in/verification. Sending a quote requires session;
   spoofed email, malformed lines and unknown SKUs create no partial quotation.
10. Two equivalent submissions return one request; customer sees it Under review.
11. Native stage order/status fixtures appear only for their owner and are cleaned.

Registration delivery is tested with an isolated protected outbox. Production
SendGrid configuration is checked with sandbox mode (no message delivered);
receipt evidence must distinguish API acceptance from a real mailbox delivery.

## Payment UAT

До активации: `/api/payments/config` сообщает disabled/readiness state, card form
на сайте отсутствует.

После получения UAT inputs проверяются approved, declined, cancelled, repeated
notification, amount mismatch и invalid provider result. ERP effect создается
только после server verification.

## Release acceptance

Приемка завершена, когда `npm run verify`, public smoke, visual smoke, exact SHA,
container status и применимые role scenarios подтверждены для одного release
commit. Payment production approval является отдельным gate.

## Личная история

`npm run test:integration` проверяет два контакта одного клиента, общий адрес, вторую компанию, смешанные и неполные строки, пагинацию, прямые запросы и недоступность чужой платёжной сессии. Тест использует SQLite в памяти. В CI команда `TEST_DISPOSABLE_MARIADB=true npm run test:integration` повторяет проверки во временном контейнере MariaDB. Не запускать создание фикстур в базе ERP. На изолированной копии с локальным почтовым ящиком проверить регистрацию, свою заявку, повтор, чужой номер, выход и отзыв сессии. Очистить только созданные проверкой записи и сверить остатки.

## Одновременное создание предложений

На изолированном стенде одновременно отправить две разные заявки от покупателей Cash и Account. Каждая должна получить свой номер предложения с первого обращения к сайту. Повторить каждую отправку с исходными данными и идентификатором. Сверить номера в ответах и убедиться, что в ERP создано ровно одно предложение на каждый идентификатор.

## Одновременные чтения каталога

`npm run test:observability` проверяет порядок, пределы, отказ очереди, восстановление после ошибки, раздельные параметры цен и метрики. `npm run test:erpnext-layer` проверяет совместное чтение, фильтры, список артикулов и права на фотографии. `npm run test:customer-quotes` сверяет цены выбранных артикулов с общей выборкой и исключение индивидуальных условий.

На копии 18494 сравнить контрольные суммы ответов и задержки в одинаковых группах запросов до и после выпуска. Повторить одновременно HTTP, Chrome и сценарий кабинета с заявкой. Отдельно заполнить очередь, проверить управляемый отказ, доступность кабинета и восстановление. Записать пики, остаток памяти, OOM и перезапуски БД. Удалить только свои тестовые данные. Нагрузочные прогоны проводить на изолированной копии.

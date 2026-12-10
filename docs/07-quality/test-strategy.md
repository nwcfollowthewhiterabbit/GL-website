# Стратегия качества

## Остатки по складам

`npm run test:customer-quotes` проверяет единый расчёт на временной SQLite, а интеграционный CI выполняет те же запросы на отдельной MariaDB. Проверяются фильтры склада, два места хранения, полная и частичная бронь, освобождение, повторные строки артикула в разных фасовках и дробный коэффициент. Перед выпуском сверить одиночную карточку и проверку заявки с доступным количеством на изолированной ERP. SQL-проверка не подтверждает защищённость отгрузки в ERP.

## Локальная обязательная проверка

```bash
npm run verify
```

Команда выполняет:

1. repository structure, links, secret policy и CI policy;
2. 56 foundation unit/contract tests;
3. TypeScript typecheck;
4. account authentication tests;
5. account isolation, quote idempotency, fallback и payment notification
   contract tests;
6. Windcave adapter tests;
7. production build.
8. configured runtime adapter probes/evidence through `check:release`.

## Runtime smoke

```bash
SMOKE_BASE_URL=https://testing.greenleafpacific.com npm run smoke
```

Проверяются catalog APIs, protected routes, customer login availability,
security headers, CORS, editorial routes и compliance assets.

## Browser regression

```bash
VISUAL_BASE_URL=https://testing.greenleafpacific.com npm run visual:smoke
```

Проверяются mobile `390px` и desktop `1440px`: catalog, basket, account login,
authenticated account, policies, payment security, operations и about pages.
Тест также проверяет отсутствие horizontal overflow и загрузку изображений.

## ERP integration

```bash
npm run erpnext:validate:docker
```

Strict ERP validation применяется перед production/UAT изменениями fixtures.

## Изменение и минимальный набор

| Изменение | Обязательные проверки |
|---|---|
| Docs/CI | repository + foundation tests |
| UI/CSS | verify + visual smoke |
| Account/security | verify + actual login/session + visual smoke |
| ERP catalog/write | verify + ERP validation + smoke |
| Payment | verify + UAT provider scenarios + ERP result check |
| Deploy/runtime | verify + backup evidence + smoke + visual + container status |
| Schema migration | verify + migration checksum/startup + instance validation |

Тестовые записи маркируются `GL-WEB-E2E-<RUN_ID>` и удаляются, если они не
являются согласованным постоянным fixture.

## Деревянная мебель · 8 декабря 2026

Проверяем все старые пути коллекции, изображения, разные исполнения, недопустимый выбор и повтор. Запись проверяем на изолированной копии с адресной очисткой. [Условия и проверка](../05-decisions/ADR-0003-wood-quotation.md).

### Уточнение 10 декабря 2026

Проверить все 396 ID, пояснение старого пути таблички, восемь уточнений и перенос ставки при коротком описании. Тест wood-draft-rates-test.mjs отдельно проверяет дату, валюту, список, единицу, конфликт и специальные условия. Повторить заявку только на изолированной копии.

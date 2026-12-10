# Трассировка требований

[Постраничная сверка IPG](westpac-windcave-readiness.md) связывает требования с адресами, результатами и ответственными. Сценарии платёжной приёмки перечислены в [протоколе](windcave-uat.md).

| Требование | Реализация | Проверка |
|---|---|---|
| ERP-backed catalog | `api/catalog-service.mjs`, storefront components | smoke + ERP validation |
| Idempotent quotation | quote API, stable client id and ERP fields | `test:integration` + smoke |
| Password customer login | versioned session, account service, `AccountPage.tsx` | `test:account` + actual login |
| Verified registration/recovery | account self-service, challenge migration003, SendGrid transport | `test:self-service` + isolated mailbox flow |
| Account-bound quote/no payments | quote identity binding, complete cart validation, quote basket | `test:customer-quotes` + runtime quote replay |
| Full customer history | paged scoped quotes/orders/invoices | history contract + runtime owner/foreign checks |
| Customer isolation | scoped queries plus result boundary check | `test:integration` + protected route |
| Страницы возврата, личный статус, сверка и уведомления | [ADR-0004](../05-decisions/ADR-0004-windcave-invoice.md), payment-routes, InvoicePayment | test:payments, smoke, scripts/payment-ui-smoke.mjs и [испытания](windcave-uat.md) |
| Windcave HPP only | server-side session/notification verification | `test:payments` + `test:integration` + UAT |
| Idempotent ERP payment effect | website payment event + transaction reference lookup | `test:integration` + Windcave UAT |
| Controlled static fallback | source metadata and runtime policy | `test:integration` + storefront diagnostics |
| No indexing on testing | Nginx/static compliance | smoke |
| Responsive UI | React/CSS | visual smoke 390/1440 |
| Repository safety | foundation scripts/contracts | `check:repository` + foundation tests |
| Reproducible release | configured runtime adapters and evidence schema | `check:release` + runtime evidence |
| Runtime observability | metrics, structured logs, monitor/webhook | instance validation + alert test |

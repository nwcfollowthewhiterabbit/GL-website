# Backlog

## Future payment phase (not a blocker for quote-only release)

- [Сверка Westpac](../07-quality/westpac-windcave-readiness.md) и [испытания](../07-quality/windcave-uat.md). Согласовать реквизиты, графику, документы PCI и конечный адрес.
- Подтвердить на UAT переход, 3DS, возврат, уведомления, повторную сверку и обработку расхождений по [ADR-0004](../05-decisions/ADR-0004-windcave-invoice.md).
- Перед отдельным включением заменить сообщения режима заявок, сверить тексты ERP и разрешённые знаки, перепроверить конечный адрес.
- [Проверка прав](../08-operations/payment-preflight.md) выявила ограничения SQL и REST. Спроектировать ограниченную роль или узкий метод ERP, проверить отказы для посторонних документов.
- Windcave UAT credentials.
- Подтверждение Sales Invoice/outstanding-total как payable rule.
- ERP Payment Entry account mapping и UAT approval.

## High

- Self-service password recovery и verified self-registration входят в текущий
  customer release; критерии приёмки — в quality guide.
- Windcave callback/3DS/duplicate-notification UAT evidence.
- Controlled restore drill evidence.
- Public runtime validation evidence.

## Medium

- Customer-specific price lists.
- Multiple product images.
- Product of the month controls.
- Website Content Manager permission review.

## Source

Развернутые продуктовые критерии находятся в
[../launch-readiness-backlog.md](../launch-readiness-backlog.md).

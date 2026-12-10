# Открытые вопросы

[Сверка требований банка](../07-quality/westpac-windcave-readiness.md) разделяет предварительный просмотр, испытания и допуск к оплате. Ключи получать по защищённому каналу. В ответах фиксировать только факт доступности.

## Перед переносом витрины

В карточке backlog.main-storefront согласовать ответственного, резерв, канал и срок ответа, адрес и окно переноса. Правила согласия, выдачи, резерва и территории определены в [требованиях](confirmed-requirements.md). Подтвердить у банка формат опубликованного имени и номера компании, уточнить факс, спорные описания упаковок и отмену. Отдельно согласовать наличные или терминал при доставке, перевод, отсрочку, самовывоз, смешанные корзины и учёт авансов, отказов и возвратов. Общие публичные условия зафиксированы в [требованиях](confirmed-requirements.md). Получить позицию банка по допустимым знакам карт, современным знакам 3DS и моменту публикации. [Процесс](../02-processes/storefront-rollout.md).

## Блокируют payment UAT

Проверка 10 декабря выявила ограниченные права чтения данных учёта и отсутствие необходимых прав проведения. Как ограничить операцию одним подтверждённым платежом по своему счёту? Согласовать с финансами и проверить на изолированной ERP. [Проверка без записи](../08-operations/payment-preflight.md).

1. Какие Windcave UAT username и API key назначены merchant?
2. Подтверждает ли команда реализованный payable source: submitted Sales
   Invoice и его текущий `outstanding_amount`?
3. Гарантирует ли Sales Invoice, что VAT, delivery и deposit уже отражены до
   HPP session?
4. Какие ERPNext mode-of-payment, receivable и Windcave clearing accounts
   использовать для Payment Entry?

## Блокируют подписание PCI SAQ A-EP

1. Westpac сообщил, что Windcave покрывает vulnerability scanning при HPP, но
   присланный Westpac SAQ A-EP v4.0.1 требует в пункте 11.3.2 passing external
   scan от PCI SSC Approved Scanning Vendor не реже одного раза в три месяца.
   Перед заполнением Requirement 11 обязательно напомнить об этом расхождении
   и получить письменное указание Westpac: кто выполняет merchant-side ASV
   scan и какое evidence должно быть приложено.
2. Подтверждает ли Westpac, что именно SAQ A-EP, а не SAQ A, является
   обязательной формой для финального Windcave HPP redirect?
3. Кто является merchant executive signatory и официальным PCI contact?
4. Какие hosting, development/operations и другие TPSP входят в assessment
   scope, и получены ли их актуальные PCI compliance подтверждения?

## Можно уточнить на техническом этапе

1. Refund выполняется только в Windcave portal или через API сайта?
2. Какие test cards и 3-D Secure scenarios обязательны для UAT sign-off?
3. Нужен ли отдельный customer-facing payment receipt кроме ERP invoice?

## Backlog, не блокирует текущую итерацию

1. Customer-group price lists после входа.
2. Multiple product images.
3. Точные permissions роли Website Content Manager.

Self-registration/email verification и password recovery включены владельцем
в customer release от2026-11-17; используется существующий Sales Team SendGrid sender.

Ответ переносится в
[confirmed requirements](confirmed-requirements.md), а долговременное
техническое решение оформляется ADR.

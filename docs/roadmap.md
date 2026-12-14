# Roadmap

[Выпуск 14 декабря](08-operations/releases/2026-12-14-prices-availability-and-catalogues.md) — пять складов, Standard Selling и торговые ставки, исключения Cookware, рекомендации, каталоги по категориям и брендам, WhatsApp и измерение событий Meta. Последующие решения по порогу и пропускам цен см. в [вопросах](01-discovery/open-questions.md).

На витрине действует [расчёт свободного остатка](03-domain/invariants.md). [Проверки выпуска](08-operations/releases/2026-12-10-stock-reservation.md). Перед подтверждением заказа продажи сверяют фактический склад в ERP.

[Текущая готовность к проверке Westpac](07-quality/westpac-windcave-readiness.md). Сначала запросить замечания по страницам. Для итоговой проверки завершить клиентский путь и испытания Windcave.

Приоритет 8 декабря — [предварительная проверка сайта и запуск заявок](02-processes/storefront-rollout.md). Подготовку Windcave вести параллельно. Запуск заявок не зависит от подключения карт.

## Текущий этап: customer release без онлайн-оплаты

- Поддерживать approved visual baseline.
- Регистрация с подтверждением email, восстановление пароля, корзина → draft Quotation, статусы и постраничная история своих документов.
- На testing подключена рабочая ERP. Перед переносом проверить передачу заявки продажам и повторить приёмку затронутых сценариев на копии.
- Устранить catalog/content quality gaps через ERP controls.
- Сохранить noindex и безопасные testing defaults.

## Следующий этап: Windcave UAT

- Получить UAT credentials.
- Подтвердить реализованный Sales Invoice/outstanding-total payment mode.
- Проверить HPP redirect, approved, declined, cancelled и notification.
- Подтвердить идемпотентную Payment Entry запись в UAT.
- Выполнить Westpac review и SAQ A-EP, включая письменное разрешение
  расхождения по merchant-side ASV scanning.

## Перед production

- Провести controlled restore drill и сохранить evidence.
- Подтвердить production domain, TLS, monitoring и incident ownership.
- Установить production credentials только в runtime.
- Пройти acceptance на mobile/desktop и customer/admin roles.
- Включить индексацию только отдельным решением после launch approval.

Подробный продуктовый backlog:
[launch-readiness-backlog.md](launch-readiness-backlog.md).

## Деревянная мебель · 8 декабря 2026

В выпуске 10 декабря учтены 396 моделей. Для 312 отделу продаж осталось определить стандартную ставку или сохранить индивидуальный расчёт. [Условия и проверка](05-decisions/ADR-0003-wood-quotation.md).

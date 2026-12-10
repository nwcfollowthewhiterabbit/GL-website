# Подтвержденные требования

## Приоритет от 8 декабря 2026 года

Подготовить предварительную проверку Westpac на testing. На первом этапе оставить Request a quote без приёма платежей. Оплату при доставке и онлайн согласовать с владельцем отдельно. [Порядок и открытые решения](../02-processes/storefront-rollout.md).

## Storefront

- ERPNext является источником item, item group, price, stock и customer data.
- Каталог, корзина и черновик котировки показывают упаковки и количество. Item Price и суммы скрыты до подтверждения котировки отделом продаж.
- Товары без валидного изображения, цены или описания не публикуются согласно
  storefront rules.
- Запрос с сайта создает draft ERPNext Quotation и защищен от дублей.
- Индексация testing URL выключена.

## Customer account

- Существующий или созданный backend-клиент входит по email и паролю.
- Self-registration начинается с email; одноразовая ссылка подтверждает владение
  почтой до ввода пароля и создания Customer/credential. Старые ERP Customer и
  Contact связи переиспользуются; чужие документы недоступны.
- Self-service reset использует отдельную одноразовую ссылку; смена пароля
  отзывает старые сессии и не включает отключённый доступ.
- Решение владельца от 8 декабря 2026 года по backlog.main-storefront. Каждый покупатель видит только свои документы, включая сотрудников одного Customer. Неоднозначная принадлежность закрывает доступ. [Правила проверки](../04-architecture/access-control.md).
- В кабинете доступны orders, quotations, invoices и customer-friendly status.
- История загружается страницами, а детали показывают фактический статус ERP.
- Каталог/корзина доступны гостю, отправка котировки — только вошедшему клиенту.
- API связывает заявку с проверенным email и Customer текущего credential;
  подмена email отклоняется. Невалидная корзина не создаёт частичную котировку.
- Релиз без онлайн-оплаты: отправка создаёт только draft Quotation, окончательные
  цены, наличие и доставка подтверждаются sales. Создание заказа — штатный ERP процесс.
- Session cookie: signed, `HttpOnly`, `Secure`, `SameSite=Lax`.

## Payments

- Провайдер: Windcave.
- Метод: Hosted Payment Page; cardholder data остается у Windcave.
- Карты: Visa, Mastercard, American Express.
- Валюта transaction/settlement: FJD.
- Westpac прислал для заполнения PCI DSS v4.0.1 SAQ A-EP для Windcave HPP.
  Требование 11.3.2 по merchant-side ASV scanning требует отдельного
  письменного согласования с Westpac до подписания анкеты.
- Testing URL допускается для Westpac review.
- Payment остается выключенным до UAT credentials и проверки callback flow.

## Operations

- Source of truth: GitHub repository, branch `main`.
- Website runtime отделен от ERP stack.
- Website deploy не должен менять или включать backup ERP.
- После frontend/runtime изменения обязательны соответствующие unit, build,
  smoke и visual checks.

## Деревянная мебель · 8 декабря 2026

Мебель доступна для запроса с выбором исполнения. 10 декабря уточнены восемь сопоставлений. Менеджеру нужен актуальный список недостающих стандартных ставок. Исторические суммы остаются справочными. [Условия и проверка](../05-decisions/ADR-0003-wood-quotation.md).

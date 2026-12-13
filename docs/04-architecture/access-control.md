# Контроль доступа

## Коммерческие цены · 13 декабря 2026

GET /api/account/prices требует проверенной сессии и однозначной связи Customer. Используется только его собственный активный прайс продаж в FJD для компании или явно присвоенный High Priority. Группа и сумма корзины права не выдают. Публичные данные не содержат ставок. Закрытый ответ имеет no-store и X-Account-Scope. При смене сессии и ошибке закрытые цены сбрасываются. Реклама не загружается в кабинете и на возврате оплаты.

## Личная история покупателя

Решение владельца от 8 декабря 2026 года по backlog.main-storefront распространяется на всех покупателей, включая разные контакты одной компании. Сайт различает подтверждённые учётные записи. Если люди пользуются одним ящиком и паролем, отделить их друг от друга невозможно. Для индивидуального доступа каждому нужен отдельный адрес.

Правила в `api/document-access.mjs` применяются до пагинации, в карточке со строками и при проверке счёта для оплаты. Чужой номер возвращает тот же 404, что отсутствующий. Административная сводка остаётся общей и требует отдельного ключа.

1. Учитывается только Customer действующего логина. При нескольких подходящих Customer самостоятельная регистрация останавливается. Если один адрес связан с несколькими Contact, выдача и отправка заявки закрыты до уточнения.
2. Компаниям доступны только собственные заявки сайта и однозначно связанные с ними документы. Проверяются источник, ключ, адрес и исходный запрос. В новой заявке сайт сохраняет идентификатор логина, время регистрации и Customer. Для прежних заявок без этой привязки дополнительно проверяются исходная метка и создание после регистрации с учётом разницы между временем Фиджи и UTC. Имя почтового ящика само по себе не определяет права. Автоматический контакт ERP не меняет владельца заявки.
3. Обычная история без веб-заявки возможна только для Individual. Нужны одновременно адрес документа, конкретный Contact с тем же основным адресом и действующая связь с Customer.
4. Если заказ ссылается на котировку или счёт на заказ, каждая строка должна вести к конкретной строке доступного документа той же компании ERP. Заполненные контакт и адрес последующего документа должны соответствовать владельцу. Смешанные и оборванные цепочки скрываются. Наследование через другие типы документов не выполняется.
5. Черновики заказов и счетов скрыты. Черновики котировок доступны владельцу без сумм. Отменённые выпущенные документы остаются в личной истории. При 401 интерфейс очищает историю и игнорирует запоздалые ответы.
6. Кабинет не передаёт внутренние заметки и реквизиты автоматически подставленного контакта. Прокси `/api/files/` сверяет имя с опубликованным изображением товара и ограничивает тип ответа. Права на самом ERP управляются отдельно.

Если запись пропала, продажи проверяют личность покупателя, исходный запрос, Contact и связи строк. Сохранённая история ERP не меняется при фильтрации. При недоказуемой связи документ передают отдельно после проверки права получателя.

| Роль | Публичный catalog | Свои документы | Чужие документы | Admin API | ERP content |
|---|---:|---:|---:|---:|---:|
| Anonymous | да | нет | нет | нет | нет |
| Customer | да | да | нет | нет | нет |
| Website administrator | да | по admin process | по admin process | да | разрешенные DocTypes |
| Integration service | API only | scoped operations | только необходимый integration scope | service token | минимальные ERP permissions |
| Deployment operator | read-only public checks | нет | нет | нет | не изменяет ERP |

## Customer authentication

- Существующим ERP Customer password назначается через защищенный admin API.
- Хранится только `scrypt` hash и salt.
- Login error не подтверждает существование email.
- Session подписана отдельным secret, содержит credential version и передается
  secure cookie.
- При выходе API отзывает конкретную сессию в общей для экземпляров API таблице. Другие браузеры сохраняют свои сессии. При недоступности хранилища клиент получает ошибку и может повторить выход.
- Password reset, disable и enable увеличивают credential version; все ранее
  выданные cookie после этого отклоняются.
- Email должен совпасть с Customer или связанным Contact. Отдельный Frappe
  Website User поддерживается, но не требуется для Customer, созданного через
  backend.

## Customer lifecycle

- `POST /api/admin/customer-access/link` проверяет существующую связь email с
  Customer/Contact, но не создает ERP-записи и пароль.
- `POST /api/admin/customer-access/password` устанавливает или сбрасывает пароль,
  включает доступ и отзывает старые сессии.
- `POST /api/admin/customer-access/disable` выключает website credential и
  отзывает старые сессии, не изменяя ERP User.
- `POST /api/admin/customer-access/enable` повторно включает существующий
  credential без смены пароля и также отзывает старые сессии.
- Все admin endpoints защищены `ADMIN_API_TOKEN` и rate limit.
- Self-registration и recovery используют email-first single-use challenge.
  Registration не перезаписывает credential; reset не включает disabled access.
  Password вводится только после mailbox link. Challenge хранит SHA-256 token,
  срок и использованность; reset связан с версией credential.
  IP и durable per-email throttles ограничивают отправку. SendGrid sender —
  существующий Sales Team; секрет доступен только backend через protected env.
  Isolated test outbox допускается только при explicit test environment.
- Активный ERP System User может подтвердить почту и создать отдельный website
  credential. Регистрация/reset не меняют ERP User, `__Auth` или роли; доступ
  остаётся ограничен проверенными Customer/Contact links. Отключённый ERP User
  и отключённый website credential не получают доступ через self-service.
- Quote creation требует verified session и использует Customer credential,
  а не присланное браузером имя Customer. Изменённый email отклоняется.

Credential и payment event tables создаются не request-кодом, а
`api/migrations/runner.mjs`. Migration ids/checksums записываются в
`tabGL Website Schema Migration`; изменившаяся уже примененная migration
блокирует API startup.

## Backend enforcement

UI не является границей доступа. Проверки повторяются для:

- account session endpoint;
- quotation/order/invoice list;
- document detail by name;
- admin and sync endpoints;
- payment session creation;
- ERP write operations.

Прямой URL или измененный request не должен расширять customer scope.

## ERP Website Control Center

ERP System Manager может выполнять только list/link/disable через
`greenleaf_website.control_center.customer_access`. Proxy проверяет роль и POST
для изменений, использует отдельный внутренний API URL и server-only admin token.
В boot нет token или внутреннего URL. Site config не принимает arbitrary path,
query, userinfo или redirect. Браузер не обращается к protected website admin
API напрямую. Остальные ERP роли управляют content только через штатные формы и
DocType permissions; видимость Page не добавляет им customer-admin права.

## Деревянная мебель · 8 декабря 2026

Гость видит разрешённые фотографии и публичные характеристики видимых моделей. SQL читает только parent, parenttype, parentfield, idx, kind, label, value_text, selection, is_required и swatch_url таблицы GreenLeaf Wood Specification. Создание черновика и проверка владельца используют обычный путь кабинета. [Условия и проверка](../05-decisions/ADR-0003-wood-quotation.md).

### Уточнение 10 декабря 2026

Сервис читает действующие общие ставки для видимых моделей на стороне сервера. В ответе корзины и покупательском представлении черновика нет ставок и сумм. Права SQL не расширялись.

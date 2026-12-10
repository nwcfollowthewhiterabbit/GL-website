# Release checklist

## Заявки и банковская проверка

Для выпуска с заявками проверить, что приём карт и запись оплат выключены, клиент видит только свои документы, а продажи находят заявку и регистрируют звонок. Сверить [порядок перехода](../02-processes/storefront-rollout.md). На testing повторить публичную проверку из [таблицы Westpac](../07-quality/westpac-windcave-readiness.md).

Для включения карт отдельно приложить закрытый протокол UAT, сверку финансов, применимые документы PCI, ответ банка по конечному адресу и решение владельца. Подготовить остановку новых оплат и сверку незавершённых. Успех CI не меняет статус приёмки.

Release record должен подтвердить:

## Source

- рабочее дерево чистое;
- branch `main`;
- local, GitHub и deployed SHA совпадают;
- CI успешен для exact SHA.

## Validation

- `npm run verify`;
- применимые ERP/integration tests;
- public smoke;
- visual smoke для UI changes;
- actual role scenario для account/payment changes.

## Проверки перед заменой образов

- Сверить права на файлы исходной копии после обновления. При строгой umask новые файлы могут стать недоступны непривилегированному пользователю внутри контейнера. Проверить чтение собранного API его штатным пользователем, импорт модулей, доступность статических страниц и nginx -t до остановки старых контейнеров. Не менять права секретов и рабочих каталогов данных.
- Проверить [готовность учёта](payment-preflight.md) отдельно от режима заявок. Для выпуска с заявками отсутствие доступа к проведению платежей ожидаемо. Не открывать его ради успешного статуса.
- При изменении оплаты сверить три страницы возврата и источник состояния. После развёртывания сравнить публичные страницы с проверенной сборкой командой из [таблицы IPG](../07-quality/westpac-windcave-readiness.md).

## Runtime

- target environment указан явно;
- website backup/rollback point проверен;
- ERP stack исключен из target;
- build/restart завершен;
- health, containers и logs проверены;
- payment/indexing flags не изменены случайно.

## Handover

- scope, limitations и manual checks сообщены;
- user manual/changelog обновлены;
- temporary test data очищены;
- release evidence не содержит secrets.

`automation.state = "configured"` подтверждается `npm run check:release`.
Фактический release все равно требует evidence конкретного backup/deploy и
runtime validation run.

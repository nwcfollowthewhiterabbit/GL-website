# Наблюдаемость

## Active runtime — 2026-11-17

В новом website с production ERP и private rehearsal запущен source-provided `monitor` service из того
же API image. Интервал — 60 секунд; проверяются HTTP health, storefront diagnostics
и payment readiness. Контейнеры подключены к соответствующей isolated network,
не имеют ERP credentials и не отправляют внешний webhook. Docker logs ограничены
10 MB × 3 на контейнер. Alerts пока остаются в логах; external recipient/on-call
не объявляются настроенными.

## Текущие сигналы

- Public `/health`.
- Protected Prometheus-compatible `/api/admin/metrics`.
- Docker container status.
- Structured JSON API/monitor logs.
- `monitor` container выполняет health/storefront/payment-readiness checks.
- `ALERT_WEBHOOK_URL` доставляет critical/recovery alert во внешнюю систему;
  при необходимости используется `ALERT_WEBHOOK_BEARER_TOKEN`.
- Public smoke suite.
- Browser visual suite.
- ERPNext validation script.
- GitHub CI for exact commit SHA.

## После deploy

Проверяются:

1. web/api containers находятся в `Up`;
2. API log не содержит startup/runtime errors;
3. health возвращает success;
4. smoke и visual checks проходят;
5. account/payment readiness соответствует environment flags.

## Метрики

Metrics endpoint содержит process uptime, HTTP request counters/duration и
payment notification outcome/effect counters. Endpoint защищен
`ADMIN_API_TOKEN`; scraper должен использовать Bearer token.

## Alerts

Monitor выполняется каждые `MONITOR_INTERVAL_SECONDS` (минимум 30 секунд),
дедуплицирует одинаковый incident и отправляет recovery после восстановления.
Без `ALERT_WEBHOOK_URL` alert остается в structured container log. Конкретный
webhook recipient и on-call schedule являются environment/operations
configuration, а не значениями repository.

## Память и очередь каталога

Один процесс API одновременно выполняет до двух больших выборок каталога. В очереди помещаются ещё 16 разных расчётов, всего до 64 читателей на этом уровне. Ожидание начала расчёта ограничено 15 секундами. Выполняющийся SQL занимает своё место до завершения. При переполнении или просрочке API отвечает 503 `catalog_busy` и `Retry-After: 5`. Прежние короткие кэши публичных страниц сохраняют свои сроки. Новая очередь объединяет только одновременные чтения с одинаковыми SQL и параметрами, включая валюту, дату и прайс-лист. В метриках нет текста поиска, SQL и параметров.

Проверка доступа к файлу всегда получает собственный результат. Заявки, личные данные и оплата не делят результаты через эту очередь. Точные запросы одного артикула и расчёт корзины отбирают нужные коды до группировки цен и остатков. Для списка опубликованных артикулов остатки не нужны. Личный прайс не входит в общедоступную выборку.

Пул API допускает восемь соединений и до 128 ожидающих запросов к соединению. Он сокращает число простаивающих соединений до трёх, закрывает их через 30 секунд простоя и хранит до 64 подготовленных выражений на соединение. Отдельные короткие соединения для блокировок, ERP и другие процессы учитываются сверх пула. При добавлении процессов лимиты суммируются.

Проверяйте защищённые метрики с префиксом `gl_catalog_reads_`. Текущие значения `active`, `queued` и `readers` отражают большие выборки этого процесса. Счётчики `started_total` и `shared_total` показывают число расчётов и присоединившихся читателей. Рост `full_total` или `expired_total` требует сверки с ответами 503, задержками, числом соединений и запасом памяти БД. Счётчики обнуляются при перезапуске API.

Для ограниченной копии 18494 проверьте состояние контейнера БД, события OOM, перезапуски и запас по cgroup. Учитывайте отдельно общий расход, анонимную память и оценку рабочего объёма `memory.current - inactive_file`. При новом OOM, swap или рабочем запасе менее 128 МиБ прекратите нагрузочные прогоны, сохраните время и показатели, проверьте резервирование и длительные SQL. Лимиты вспомогательных кэшей копии и локальная проверка описаны в операционном репозитории GreenLeaf, `ops/sites/clone-memory-20261208/`. Их область ограничена этой копией.

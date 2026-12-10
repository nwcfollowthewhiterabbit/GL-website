# Исходные материалы

## Westpac и Windcave

[Состояние по каждому требованию](../../07-quality/westpac-windcave-readiness.md). Для сверки версии использовать SHA-256 исходного файла. Даты переписки приведены по UTC за 2026 год.

| Источник | Как использовать |
|---|---|
| IPG Checklist & Requirements.pdf, стр. 1–5 | Сведения о продавце, условия, карты, 3DS, PCI и подписи. SHA-256 `746562da1e0f6aafc983df265254f59046e50e292d68d7cc11e698414145722d` |
| PCI-DSS-v4-0-1-SAQ-A-EP (E-Commerce).pdf | Присланная форма, в частности §11.3.2 и подтверждение соответствия. SHA-256 `bbda99195794ed3f4f811d4e94a74a766b35be394a31c68db0266f5a76dc2642` |
| Ответ Westpac, 20 июля | Допускается неиндексируемый testing, предусмотрен переход на Windcave HPP. Карты и FJD указаны в требованиях |
| Переписка 24 и 28 июля | Отдельно проверить действующую оферту, подпись и форму PCI. Прежнее кредитное решение недостаточно для запуска |
| Ответ Westpac, 24 августа | Проверить доставку приглашения Activations у адресата. Для итогового рассмотрения подтвердить интеграцию и тестовые операции |

Закрытый операционный репозиторий GreenLeaf содержит указатели на оригиналы и переписку в `docs/evidence/windcave-readiness-20261210/`. При изменении формы или требований добавить новую версию и дату, обновить таблицу проверки. Не копировать сюда письма, вложения и учётные данные.

## Остальные материалы

- Техническое задание `ТЗ GL new website.docx`.
- Текущий testing runtime и repository history.
- ERPNext schema/data observations, зафиксированные в
  [../../integration-map.md](../../integration-map.md).
- Legacy OpenCart/ERPNext analysis:
  [../../legacy-sync-analysis.md](../../legacy-sync-analysis.md).
- Product backlog:
  [../../launch-readiness-backlog.md](../../launch-readiness-backlog.md).

Binary source files не дублируются в этом разделе без необходимости. Секреты и
персональные данные в sources не помещаются.

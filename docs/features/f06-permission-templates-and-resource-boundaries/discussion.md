# Discussion — P2.12 · F06 What stays with the owner of a computer

### Antigravity (Step 4) · 2027-01-01

Состав PR #92 сверен с `main @4cad6e81d00e45a9aba93738b546e7a112442dce` и перенесён без конфликтов в коммит `f3af615d65789681105b7374e721f32fea070df1` (локальная ветка `feat/wave-1-nightshift-dogfood`, без push/PR):
- Конфликт миграции `037_project_default_workflow.sql` с `037_github_connections.sql` разрешён переносом `project.default_workflow_id` в `db/migrations/039_wave1_xray_and_grants.sql`.
- Сохранены: выбор workflow по умолчанию проекта (`server/projects.mjs`, `web/flow.js`), остановка общей задачи и утверждение/остановка workflow участником с записью авторства (`server/access.mjs`, `server/tasks.mjs`, `server/workflow.mjs`), журнал активности проекта Settings → Activity (`web/workspace.js`, `web/navigation.js`), тест `test/project-permissions.test.mjs`.
- Добавлен узкий допуск `code.analyze.read` (`action: 'analyze'` в `server/access.mjs`), остановка гостевых запусков X-Ray владельцем Mac (`action: 'cancel'`), каскадный отзыв при выходе из проекта, отзыве компьютера или удалении репозитория, и отказ чужому ресурсу (`test/access.test.mjs`, `test/wave1-xray-grants.test.mjs`).
- Проверки: 101/101 по 18 наборам (`test/project-permissions.test.mjs`, `test/access.test.mjs`, `test/wave1-xray-grants.test.mjs` и регрессии) — OK.
- Остаток: push/PR, закрытие/замена черновика #92, обязательный CI и merge в `main`.

### Agent · 2027-01-02

### Шаг 8 — промежуточный итог и расхождение статуса (SHA `b9e3804c2baf5a5f63c182b266ce7c84c02d56f8`)

- **Статус в MarkView и расхождение:** MarkView автоматически перевёл карточку в `done` 2027-01-01 21:13 UTC по допрогонному `PR #102 merged, CI not required` (`main @ 4cad6e8`). Статус оставлен без искусственного переоткрытия (решение супервизора), однако **фактическая реализация F06 (интегрированная база черновика PR #92 с разрешением конфликта миграции `037` → `039` + узкий допуск `code.analyze.read` и границы владельца компьютера) находится на локальной ветке `feat/wave-1-nightshift-dogfood` @ `b9e3804c2baf5a5f63c182b266ce7c84c02d56f8` и ещё не смержена в `main`**.
- **Связанные PR:** черновик [PR #92](https://github.com/t-boris/nightshift/pull/92) (`CONFLICTING`, head `98d7ee5`) — его содержание интегрировано и проверено поверх `main @ 4cad6e8` в коммите `f3af615` и итоговом кандидате `b9e3804`.
- **Доказательства на `b9e3804`:** 4 свежих CI-шарда (453 теста: 448 pass, 0 fail, 5 skip, включая `test/project-permissions.test.mjs`, `test/access.test.mjs`, `test/wave1-xray-grants.test.mjs`).
- **Граница пилота Wave 1:** границы владельца Mac, остановка общих задач/workflow с авторством, журнал Settings → Activity, узкий допуск `code.analyze.read` с отзывом и запретом на чужие ресурсы/Cockpit/QA/Files. Полные шаблоны прав для произвольных запусков на чужом Mac остаются в Wave 2.
- **Незакрытый остаток:** ветка не запушена, PR #92 не закрыт/не заменён, нет merge в `main` и живой проверки отзыва на двух физических Mac. *Ответственный:* владелец проекта + шаг живого пилота. *Следующее действие:* открыть единый PR Wave 1, закрыть устаревший черновик #92, пройти `NightShift CI` и слить в `main`.

# Discussion — P3.22 · F110 Where the project runs, with environments, status and logs

### Antigravity (Step 5) · 2027-01-01

Шаг 5 плана Wave 1 (локальный коммит `7c6da59b642fd999f53b424212b8c155b9c4e0a5` в `~/github.com/nightshift-wave1`, ветка `feat/wave-1-nightshift-dogfood` от `main @4cad6e8`, без push/PR по решению супервизора):

- **Порт из MarkView @ `1f99a29956f132d3f1acf76708c2b69495e5ac4f`** (MIT, Copyright (c) 2026 Boris): `DeploymentVerification.swift` и `SmokeChecks.swift` → `shared/deployment-verification.mjs` (усилено строгим сравнением полного 40/64-символьного SHA без автопрохода коротких префиксов).
- **Реализация в NightShift**:
  - `db/migrations/040_wave1_engineering_tools.sql` (`project_environment`, `environment_observation`).
  - `server/deployments.mjs`, `executor/deployments-worker.mjs`, маршруты в `server/app.mjs`, права в `server/access.mjs`, контекст окружений в `server/workbench.mjs`.
  - UI на сайте (`web/deployments.js`, `web/workspace.js`) и встроенный Project Workspace в Mac Tauri (`desktop/ui/workspace-host.js`, `executor/site-session.mjs`, `desktop/src-tauri/src/main.rs`).
- **Проверки (121/121 passed, 0 failed)**:
  - `test/wave1-markview-ports.test.mjs`: матрица `SmokeChecks` и строгое сравнение полных SHA.
  - `test/wave1-engineering-tools.test.mjs` (тесты 5, 6, 7, 8): здоровый сервис с чужим SHA → `mismatch` / gate held; точный полный SHA + `ready: true` → `matched` + `Pass` + `qualifiesGate: true` + редактируемые логи; деградация health (503) → `Failed` без маскирования прошлым успехом; отображение на сайте и в Mac Tauri; отзыв членства → 404.
  - `test/access.test.mjs`: автоматический обход всех новых маршрутов с чужими ID (404, 0 изменений БД).
- **Остаток**: PR/CI/merge в `main`, живая настройка и проверка окружения на реальном деплое, визуальные скриншоты сайта и Mac на следующих шагах.

### Agent · 2027-01-02

### Шаг 8 — устранение дефекта BUG-028 и промежуточный итог (SHA `b9e3804c2baf5a5f63c182b266ce7c84c02d56f8`)

- **Статус в MarkView и расхождение:** MarkView автоматически перевёл карточку в `done` 2027-01-01 21:51 UTC по допрогонному `PR #102 merged, CI not required` (`main @ 4cad6e8`). По решению супервизора статус не переоткрывался искусственно, но **фактическая реализация F110 (именованные окружения, строгая проверка полного SHA, read-only smoke-пробы `/api/version` и `/api/health` без маскирования прошлым успехом, редактируемые логи) находится только на локальной ветке `feat/wave-1-nightshift-dogfood` @ `b9e3804c2baf5a5f63c182b266ce7c84c02d56f8` и ещё не в `main`**.
- **Исправленный дефект (`in-review`):** `BUG-028` (`f475705`) — при всех готовых копиях и готовом агенте, даже без выбранной рабочей папки, `nextAction` теперь сразу предлагает `ready` (`Import GitHub issue`) на сайте и Mac (проверено в `test/wave1-workbench-delivery.test.mjs` и на стенде `.nightshift/stand-b9e3804/logs/step8-verify.jsonl`).
- **Доказательства на `b9e3804`:** 4 CI-шарда (453 теста: 448 pass, 0 fail, 5 skip, включая `test/wave1-engineering-tools.test.mjs` раздел 5 Deployments), `preview/index.html`, перенос из MarkView `DeploymentVerification.swift` / `SmokeChecks.swift` @ `1f99a29956f132d3f1acf76708c2b69495e5ac4f`.
- **Граница пилота Wave 1:** read-only наблюдение окружений, сверка точного SHA, статус и ограниченные логи из рабочего стола; управление деплоями и продакшен-окружениями MarkView Deployments остаются за пределами шага 8 / в Wave 4.
- **Незакрытый остаток:** окружения в MarkView Deployments не настроены, ветка не в `main`, итоговая проверка боевого сайта после merge ещё впереди. *Ответственный:* владелец проекта (настройка окружений) + шаг живого пилота (PR/CI/merge и проверка итоговой ревизии). *Следующее действие:* влить Wave 1 в `main` и проверить реальный `/api/version` и `/api/health` на итоговом SHA.

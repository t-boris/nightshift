# Discussion — P3.23 · F111 A browser the agents drive

### Antigravity (Step 5) · 2027-01-01

Шаг 5 плана Wave 1 (локальный коммит `7c6da59b642fd999f53b424212b8c155b9c4e0a5` в `~/github.com/nightshift-wave1`, ветка `feat/wave-1-nightshift-dogfood` от `main @4cad6e8`, без push/PR по решению супервизора):

- **Порт из MarkView @ `1f99a29956f132d3f1acf76708c2b69495e5ac4f`** (MIT, Copyright (c) 2026 Boris):
  - `QARegressionExporter.swift` → `shared/qa-exporter.mjs` (автономный пакет `@playwright/test` + очистка URL + сканер утечек секретов `SECRET_LEAK`).
  - `QAVisualDiff.swift` → `shared/visual-diff.mjs` (PNG encode/decode и попиксельный diff на чистом Node 22 `node:zlib` без внешних зависимостей).
  - `markview-document-files.js` & `MarkdownDocumentChunker.swift` → `shared/document-files.mjs` и `shared/markdown-chunker.mjs`.
- **Реализация в NightShift**:
  - End-to-End QA: `db/migrations/040_wave1_engineering_tools.sql` (`qa_scenario`, `qa_run`), `server/qa.mjs`, `executor/qa-worker.mjs`, `web/qa.js` (opt-in браузер выключен по умолчанию, allowlist origin проверяется на каждом редиректе, редактирование секретов/заголовков, сверка `expectedSha`, идемпотентный баг строго в проекте запуска с отказом 409 при чужом проекте, экспорт Playwright).
  - Files/Docs/Prototype/UI Preview: `server/files.mjs`, `executor/files-worker.mjs`, `web/files.js` (чтение Git-объектов строго по полному SHA с игнорированием грязного дерева и отказом `../`/`.git`/`.env`/секретов и одолженного X-Ray Mac; Markdown с относительными изображениями из того же дерева; изолированный HTML-прототип в `<iframe sandbox="allow-scripts">` и CSP на `/api/prototypes/:prototype/frame`; захват UI Preview на allowlist-источниках и сравнение снимков before/after).
  - Доступно и на сайте, и внутри Mac Tauri (`desktop/ui/workspace-host.js`, `executor/site-session.mjs`, IPC-only CSP).
- **Проверки (121/121 passed, 0 failed)**: `test/wave1-markview-ports.test.mjs`, `test/wave1-engineering-tools.test.mjs` (тесты 3, 4, 7, 8), `test/access.test.mjs`, `test/web.test.mjs`, `test/web-modules.test.mjs`, `desktop/share.mjs` + `cargo check --quiet`.
- **Остаток**: PR/CI/merge в `main`, живая приёмка с реальным пилотным issue и визуальные скриншоты (1440/1024/390 px + Mac) на следующих шагах.

### Agent · 2027-01-02

### Шаг 8 — устранение BUG-027 / BUG-024 и промежуточный итог (SHA `b9e3804c2baf5a5f63c182b266ce7c84c02d56f8`)

- **Статус в MarkView и расхождение:** MarkView автоматически перевёл карточку в `done` 2027-01-01 21:51 UTC по допрогонному `PR #102 merged, CI not required` (`main @ 4cad6e8`). По решению супервизора статус оставлен без искусственного переоткрытия, но **фактическая реализация F111 (End-to-End QA, opt-in браузер, безопасный HTML-прототип, реальный захват скриншотов UI Preview и визуальный diff) находится только в локальной ветке `feat/wave-1-nightshift-dogfood` @ `b9e3804c2baf5a5f63c182b266ce7c84c02d56f8` и ещё не смержена в `main`**.
- **Исправленные дефекты (оба переведены в `in-review`):**
  - `BUG-027` (`20946de`, `58d71ea`): фейковая генерация цветного PNG по хэшу HTML заменена на реальный рендер через локальный Chromium/Chrome по CDP без новых npm-зависимостей (`executor/browser-capture.mjs`), с временным профилем, сохранённым sandbox (без `--no-sandbox`), локальным интерфейсом `127.0.0.1`, строгим allowlist через CDP `Fetch.enable` (блокирует чужие редиректы и подресурсы), сбором реальных ошибок консоли и честным fail-closed при отсутствии браузера (также подключено в `executor/qa-worker.mjs` для opt-in web-QA).
  - `BUG-024` (`72d4415`): 4 одновременных старта QA с одним `Idempotency-Key` возвращают `[200,200,200,201]` с одним `qaRunId` (0 ошибок 503).
- **Доказательства на `b9e3804`:**
  - Реальные 1024×600 скриншоты и попиксельный diff (`4067` изменённых пикселей, `diffRatio=0.00662`, `matched=false` при `maxDiffPixelRatio=0.001`) сохранены в `.nightshift/stand-b9e3804/shots/preview-capture-{before,after,diff}-1024x600.png` и визуально проверены.
  - В `test/wave1-engineering-tools.test.mjs` подтверждены: `0` изменённых пикселей при смене только HTML-комментария, реальный `console.error`, блокировка редиректа за пределы allowlist, реальный 1280×800 скриншот opt-in web QA, и fail-closed (`NO_BROWSER`) при отсутствии браузера.
  - 4 свежих CI-шарда: 453 теста (448 pass, 0 fail, 5 skip).
- **Граница пилота Wave 1:** opt-in браузерные и API-проверки QA, реальный захват UI Preview + pixel diff, изолированный HTML-прототип; интерактивное управление сложными пользовательскими сценариями агентами и полноценная UI-студия продолжаются в Wave 4.
- **Незакрытый остаток:** ветка не отправлена и не смержена в `main`, Playwright CLI на Mac для запуска экспортированного пакета не установлен (сам экспорт и проверка `SECRET_LEAK` пройдены). *Ответственный:* шаг живого пилота (PR/CI/merge и сквозной QA-прогон реального issue). *Следующее действие:* влить Wave 1 в `main` и прогнать QA-сценарий на реальном пилотном issue NightShift.

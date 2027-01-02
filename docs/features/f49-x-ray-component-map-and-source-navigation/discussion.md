# Discussion — P4.04 · F49 Project map checked against the code · Wave 1 pilot

### Antigravity (Step 4) · 2027-01-01

Локальная реализация пилота F49 зафиксирована коммитом `f3af615d65789681105b7374e721f32fea070df1` в worktree `~/github.com/nightshift-wave1` на ветке `feat/wave-1-nightshift-dogfood` (от `main @4cad6e81d00e45a9aba93738b546e7a112442dce`, без push и PR по решению супервизора).

**Перенос из MarkView `@1f99a29956f132d3f1acf76708c2b69495e5ac4f` (MIT, уведомления в `executor/xray/NOTICES.txt` и `web/NOTICES.txt`):**
- `executor/xray/git-reader.mjs`, `executor/xray/lexer.mjs`, `executor/xray/index.mjs` (`SourceCodeIndex`, `SourceIndexRelations`, `CodeAudit`), `executor/xray/pr-impact.mjs` (`PRWorkflowImpactAnalyzer`, `PRWorkflowCitationVerifier`, `LineRangeMapper`, `StaticDependencyTracer`), `executor/xray/worker.mjs`.
- `web/xray-projections.js` (`markview-architecture-views.js`, `markview-architecture-elements.js`), `web/xray.js` (Code, Structure, PR Impact, Audit, Review, персональные настройки и история, инспектор Source evidence, замечания и отметки ревью), `web/work.js`, `web/navigation.js`, `web/workspace.js`, `web/app.js`, `web/style.css`.
- `db/migrations/039_wave1_xray_and_grants.sql` (`xray_preference`, `xray_selection`, `xray_run` с `CHECK (provider_calls = 0)` и `CHECK (tokens_used = 0)`, `xray_finding`, `xray_review_mark`), `server/xray.mjs`, `server/app.mjs`, `server/channel.mjs`, `executor/client.mjs`.

**Проверки на `f3af615`:**
- `node scripts/test.mjs` по 18 наборам: 101/101 passed (включая `test/xray-engine.test.mjs` — перенесённые тесты MarkView, `test/wave1-xray-grants.test.mjs` — два реальных исполнителя Mac A / Mac B, совпадение снимков на одном SHA, точные ссылки на код, раздельная история и настройки, смена ревизии, отзыв, отказ для чужого ресурса, проверка UI Code/Structure/PR Impact/Audit/Review в `dom-harness.mjs`, 0 вызовов провайдера и 0 токенов, DB CHECK constraints).
- `node desktop/share.mjs && (cd desktop/src-tauri && cargo check --quiet)` — OK.

**Остаток для следующих шагов:** push/PR, обязательный CI и merge в `main`; живая приёмка на двух физических Mac и двух аккаунтах; визуальные скриншоты.

### Agent · 2027-01-02

### Шаг 8 — устранение дефектов и промежуточный итог (SHA `b9e3804c2baf5a5f63c182b266ce7c84c02d56f8`)

- **Статус в MarkView и расхождение:** MarkView автоматически перевёл карточку в `done` 2027-01-01 21:10 UTC по допрогонному `PR #102 merged, CI not required` (`main @ 4cad6e8`). По указанию супервизора статус не переоткрывался искусственно через `regression_of`, но **фактическая реализация Wave 1 находится только в локальной ветке `feat/wave-1-nightshift-dogfood` @ `b9e3804c2baf5a5f63c182b266ce7c84c02d56f8` (не запушена, PR не открыт, в `main` не смержена)**.
- **Исправленные дефекты (все переведены в `in-review`):**
  - `BUG-024` (`72d4415`): сериализация одновременных стартов X-Ray с одинаковым `Idempotency-Key` (`[200,200,200,201]`, один `runId`, 0 ошибок 503).
  - `BUG-025` (`88dab6d`): удалена необъявленная `madeParent` в `executor/workspace.mjs`, в `server/xray.mjs` и `web/xray.js` добавлены `ownPrepareRequests` и автообновление статуса с выводом реальной ошибки клонирования (`Prepare failed on Verify Mac B: GitHub could not clone...`, скриншот `.nightshift/stand-b9e3804/shots/site-xray-prepare-failed-1440.png`).
  - `BUG-026` (`e40814a`, `6e0d904`): дедупликация ожидающего `repository_request` в `requestPrepare` на собственном Mac (`[201, 200]`, ровно 1 запись).
- **Доказательства на `b9e3804`:** 4 свежих CI-шарда (453 теста: 448 pass, 0 fail, 5 skip, включая `test/xray-engine.test.mjs`, `test/wave1-xray-grants.test.mjs`), 0 токенов моделей, стенд `.nightshift/stand-b9e3804/logs/step8-verify.jsonl`, перенос из MarkView @ `1f99a29956f132d3f1acf76708c2b69495e5ac4f`.
- **Граница пилота Wave 1:** персональный статический X-Ray (Code/Structure/PR Impact/Audit/Review), выбор репо/SHA/своего или разрешённого Mac, доказательства на точном SHA. Расширенные языки, пакетный анализ и история архитектуры остаются в будущих волнах (Wave 5).
- **Незакрытый остаток, причина, ответственный и следующее действие:**
  - *Причина:* ветка не отправлена в GitHub (ограничение шага 8); живая проверка одного анализа на двух реальных аккаунтах и двух физических Mac ещё не проводилась.
  - *Ответственная роль:* владелец репозитория / второй участник пилота (живая проверка) и агент шага живого пилота (push/PR/CI/merge).
  - *Следующее действие:* запушить `feat/wave-1-nightshift-dogfood`, открыть PR, пройти `NightShift CI` и выполнить живой парный прогон X-Ray на двух физических Mac и двух аккаунтах.

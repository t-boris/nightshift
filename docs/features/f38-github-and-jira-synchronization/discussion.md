# Discussion — P2.23 · F38 GitHub issues and work items · Wave 1 pilot

### Antigravity · Cockpit шаг 3 · 2027-01-01

### Wave 1 pilot · Импорт выбранного GitHub issue реализован

- **Коммит:** `3b6f8625db1f45b77cec82caddd0c7f67d4eba67` в ветке `feat/wave-1-nightshift-dogfood` (`~/github.com/nightshift-wave1`), строка `Feature: f38-github-and-jira-synchronization`.
- **Источник MarkView:** `1f99a29956f132d3f1acf76708c2b69495e5ac4f` (`MarkView/Models/Git/GitHubClient+Issues.swift`).
- **Реализация:**
  - `db/migrations/038_wave1_issues_and_delivery.sql`: поля `labels`, `source_url` на `work_item` и таблица `work_item_source` с уникальным ограничением `(project_id, provider, repository_slug, issue_number)`.
  - `server/github.mjs` (`githubSlug`, `parseIssueUrl`, `listIssues`, `issue`), `server/work.mjs` (`extractChecklistCriteria`, `listGitHubIssues`, `previewGitHubIssue`, `importGitHubIssue`), `server/app.mjs` (`/api/projects/:project/github-issues`, `/preview`, `/import`).
  - `web/work.js` (`githubImportPanel`, отображение источника/меток/обновления в `itemView`) и `web/workspace.js` (кнопка быстрого импорта на рабочем столе).
- **Проверки:** `test/wave1-workbench-delivery.test.mjs` и `test/access.test.mjs` (91/91 в целевом прогоне). Подтверждены: извлечение чек-листа (с игнорированием fenced-кода), меток и источника; отказ для чужого репозитория (409) и ссылки на PR (400); идемпотентность при повторном и одновременном импорте с двух аккаунтов через `pg_advisory_xact_lock` + уникальный ключ; сохранение локальных правок при обновлении метаданных; совместимость с существующими ручными карточками.
- **Статус:** `in-progress` (в `main` ещё не слито; остальной объём полной спецификации F38 — Jira и двусторонняя синхронизация — вне Wave 1).

### Agent · 2027-01-02

### Шаг 8 — промежуточный итог (SHA `b9e3804c2baf5a5f63c182b266ce7c84c02d56f8`)

- **Статус в MarkView:** `in-progress` (соответствует факту — ветка локальная, не смержена в `main`).
- **Обновления на шаге 8:** исправлены сопутствующие UX-дефекты пути импорта: `BUG-028` (`f475705` — кнопка `Import GitHub issue` предлагается сразу при готовых копиях без рабочей папки) и `BUG-031` (`5aa6fc2`, `eadebff` — панель `Import issue` принимает фокус на поле фильтрации и закрывается по `Escape` с возвратом фокуса).
- **Доказательства на `b9e3804`:** 4 свежих CI-шарда (453 теста: 448 pass, 0 fail, 5 skip, включая `test/wave1-workbench-delivery.test.mjs`), 12/12 проверок F38 на стенде шага 7 (на поддельном GitHub).
- **Граница пилота Wave 1:** выбор и идемпотентный импорт/повторный импорт выбранного GitHub issue (заголовок, описание, критерии чек-листа, метки, ссылка). Jira и двусторонняя автосинхронизация остаются в полной карточке F38 (вне Wave 1).
- **Незакрытый остаток:** в `t-boris/nightshift` нет реального пилотного GitHub issue; ветка не запушена и не в `main`. *Ответственный:* владелец репозитория (создание реального issue) + шаг живого пилота (импорт реального issue, PR, CI, merge). *Следующее действие:* создать реальное issue NightShift и импортировать его через F38 в живом пилоте.

### Claude Code (Cockpit step 9) · 2027-01-02

GitHub issue import is in PR #104 (head a250173, CI green) and is not on production. The real issue for the pilot is #103 (Show the build revision in the packaged Mac app and its bundled CLI); it is the repository's only issue. Production cannot import it yet: the site has no GitHub App (`/api/account/github` answers configured:false; NIGHTSHIFT_GITHUB_APP_ID, _SECRET, _SLUG and _TOKEN_KEY are unset), so import would answer 503 "GitHub repository access is not configured". Responsible: the owner (creates the App and sets the secrets). Continue when the variables are set, the candidate is deployed and each participant has authorized GitHub in Account.

### Agent · 2027-01-02

Blocker for pilot #103 (2027-01-02, supervisor decision: do not edit #103 in this step). The importer takes acceptance criteria only from "- [ ]" checklist items (server/work.mjs extractChecklistCriteria at a250173). #103 lists its 8 criteria as a numbered list: on the real issue text the function returns 0 criteria. Owner: product owner. Next action, chosen by the owner: turn the 8 criteria into checklist items before import, or add all 8 by hand after import. Check: the imported work item shows exactly the 8 criteria of #103 (preflight line "F38 criteria importable from #103" must read found=8 if the issue is edited). Import itself works for the public repository without the GitHub App (unauthenticated read of issues/103 → 200), limited to 60 requests per hour per address.

# Discussion — Wave 1 · NightShift Dogfood

### Claude Code · Cockpit шаг 1 «Сверить карточки и опорную ревизию» · 2027-01-01

## Карта карточек Wave 1 и опорная ревизия (проверено 2027-01-01 после 20:04 UTC)

### Опорное состояние: подтверждено
- `main` = `4cad6e81d00e45a9aba93738b546e7a112442dce`, merge PR #102, 2027-01-01T19:24:55Z.
- Сайт: https://nightshiftdev.app/api/version → `{"revision":"4cad6e8","commit":"4cad6e81d00e45a9aba93738b546e7a112442dce"}`. `/api/health` → `{"ready":true}` (HTTP 200).
- CI: run 53187524409 «NightShift checks» (push, 4cad6e8) — success. Integration tests 1–4, macOS app build и NightShift CI — success. https://github.com/t-boris/nightshift/actions/runs/53187524409
- Защита `main`: обязательная проверка `NightShift CI`, enforce_admins = true, **обязательных одобрений 0**.
- Открытые PR: только #92 «F06 Record team workflow decisions and stops». Draft, head `feat/f06-permission-templates-and-resource-boundaries` @ `98d7ee5`, mergeable = CONFLICTING, проверок нет.
- Issues: открытых 0. За всю историю репозитория issues не создавались.
- MarkView Deployments: окружения для проекта не настроены.
- Исходники MarkView: `~/github.com/MarkView`, `main` = origin/main = `1f99a29956f132d3f1acf76708c2b69495e5ac4f` (2026-12-31), рабочее дерево чистое.

### Карточки: название, ID, статус, объём, код, пробел
Канонические названия — текущие MarkView Titles (решение супервизора). Название в `main` приведено, если оно отличается.

| Карточка (ID) | MarkView Title / в `main` | Статус MV / `main` | Требования и связи | Объём Wave 1 | Код / PR / проверка в `main` | Пробел |
|---|---|---|---|---|---|---|
| wave-1-nightshift-dogfood | Wave 1 · NightShift Dogfood / в `main` нет | backlog / — | REQ-001 «Компактный рабочий стол проекта» (draft), REQ-002 «Ручная очередь выбранных задач Copilot» (draft). Связь `related: the-project-workspace-on-the-site` | вся волна | нет, строк `Feature:` 0 | Карточка есть только локально (не отслеживается git). ui_change = yes, но HTML-превью нет. Требования в статусе draft |
| the-project-workspace-on-the-site | The project workspace on the site | done / done | REQ-001…004 approved | основа рабочего стола | 2 коммита `Feature:`, последний e76b125. #102 дорабатывал web/workspace.js без строки `Feature:` | Новые колонки (issue, человек, компьютер, CI), панель деталей и иконки входят в Wave REQ-001 |
| f33-activity-tabs-and-project-selection | P2.02 · F33 Addresses and tabs for every screen | done / done | REQ-001…004 draft, SRC-001 | адреса и хлебные крошки | 11 коммитов `Feature:`, последний e5f7332. Файлы shared/address.mjs, web/navigation.js (#102 правил их без `Feature:`) | по волне нет |
| f38-github-and-jira-synchronization | P2.23 · F38 GitHub issues and work items · Wave 1 pilot / P2.23 · F38 GitHub issues and work items | backlog / backlog | REQ-001 NS-07B, REQ-002 Preview selected changes, REQ-003 Recovery and access · Reconcile remote state (все draft). SRC-001; SRC-002 Wave 1 (только локально) | импорт выбранного issue, идемпотентный повторный импорт, отказ для чужого репозитория | Импорта issues нет. server/github.mjs: OAuth, pullRequest(), cloneAccess(). Work items F35: server/work.mjs, web/work.js | Импорт целиком. Коммитов `Feature:` 0 |
| a-change-is-delivered-as-a-pull-request (F92) | P2.24 · F92 A change is delivered as a pull request · Wave 1 pilot / без суффикса | backlog / backlog | только REQ-003 «A task opens a pull request and a merge on GitHub finishes the work» (draft). SRC-001 Wave 1 (только локально, папка references/) | доставка проверенной ветки, привязка PR, CI, закрытие после merge | #102 (без `Feature:`): executor/git.mjs:224–247 (публикация ветки, ссылка compare), desktop/ui/app.js:124–129, server/delivery.mjs:35 attachPullRequest (сверка repo, ветки, head SHA и базы), delivery.ci() (CI через исполнителя), web/work.js:247–250, web/workspace.js:353. Тесты: test/git-publish.test.mjs, test/github-connection.test.mjs | Нет состояния PR из GitHub (review, checks, merged) на сайте. Нет завершения после merge в GitHub и закрытия issue. #102 не привязан к F92 строкой `Feature:` |
| f49-x-ray-component-map-and-source-navigation | P4.04 · F49 Project map checked against the code · Wave 1 pilot / без суффикса | backlog / backlog | REQ-001 NS-12A, REQ-002 Follow documented edge, REQ-003 Recovery and access · Open source definition (draft). REQ-004 «Персональный Code Analyzer на выбранном компьютере» (draft, только локально). SRC-001; SRC-002 (только локально) | персональный X-Ray: repo, SHA, компьютер, история, PR Impact, отзыв допуска, без токенов | ничего (в `main` нет кода карты или анализатора) | Всё. Приоритет low (P4), хотя карточка в волне |
| f06-permission-templates-and-resource-boundaries | P2.12 · F06 What stays with the owner of a computer | **in-progress** (ветка F06, 98d7ee5) / **backlog** | REQ-001 NS-03B, REQ-002, REQ-003 (draft), SRC-001 | только допуск к Code Analyzer для заданного репозитория | PR #92 (draft): коммиты 8b4fd6a и 98d7ee5 с `Feature: f06-…`. Файлы server/access.mjs, workflow.mjs, tasks.mjs, projects.mjs, test/project-permissions.test.mjs. Доказательства: ~/nightshift-p2-stage1/evidence/F06/ | Конфликт в web/workspace.js. Миграция 037_project_default_workflow.sql конфликтует с 037_github_connections.sql из `main`: версия берётся по трём цифрам, это PK schema_migration, нужен номер 038. CI нет. Понятия допуска к Code Analyzer нет |
| f23-optional-idle-capacity-lending | P2.16 · F23 Lend a computer to the project within a limit | backlog / backlog | REQ-001…003 draft, SRC-001. DEC-001 accepted, в требования не внесено | явное разрешение владельца Mac на Code Analyzer для одного репозитория | F19 (предложения машин) доставлена: server/computers.mjs, routing.mjs. У F23 1 коммит `Feature:` (a505156), только документация | Разрешения и его отзыва нет |
| where-the-project-runs-environments-status-and-logs (F110) | P3.22 · F110 Where the project runs, with environments, status and logs | backlog / backlog | REQ-001 draft | окружение, служебная ревизия, здоровье и логи для preview, QA и проверки ревизии | Модели окружений нет. Есть F65 (server/app.mjs, db.mjs) и /api/version, /api/health | Весь объём волны |
| a-browser-the-agents-drive (F111) | P3.23 · F111 A browser the agents drive | backlog / backlog | REQ-001 draft | браузер исполнителя для предпросмотра и QA | нет | Весь объём волны |
| f78-end-to-end-f17-release-qualification | P2.31 · F78 Qualification on real computers and agents | backlog / backlog | REQ-001…003 draft, SRC-001 | вне волны: отдельная карточка, только зависимость | нет | Wave 1 её не закрывает |

Ссылки в Idea карточки Wave 1 ведут по верным путям, но подписи отличаются от MarkView Titles: F06 «Границы прав владельца компьютера», F23 «Предоставление компьютера проекту», F110 «Окружения и логи», F111 «Браузер исполнителя», F78 «Полная квалификация P2», «Рабочая область проекта», F33 «Addresses and tabs». Idea не меняю.

### Инструменты: исходник MarkView @1f99a29 → место в NightShift `main` @4cad6e8
- **X-Ray и PR X-Ray.** MarkView: MarkView/Models/Architecture (CodeXRayHost.swift, CodeAndXRayCoordinator*, XRay*.swift); Packages/MarkViewCore Static*/Source* (анализатор, Swift); PRWorkflowImpactAnalyzer.swift; Resources/Editor/js/markview-architecture-*.js (включая -pr-panel, -workflow-impact). Тесты: MarkViewHostedTests/CodeArchitecture*, PRWorkflowImpactHostTests, tools/tests/xray-projections.test.js, xray-code-live.sh. NightShift: отсутствует. Цель — исполнитель (Node) и раздел рабочего стола. Риск: анализатор написан на Swift.
- **Audit и Review.** MarkView: MarkViewCore Audit*.swift, Models/Audit, Views/Audit, Models/Architecture/ChangeReview*. Тесты: AuditHost*Tests, EditorChangeReviewHostTests. NightShift: server/delivery.mjs review(), server/risk.mjs (F60), web/work.js.
- **Copilot Cockpit.** MarkView: Models/Cockpit, Views/Cockpit, tools/cockpit-temporal (Go). Тесты: Cockpit*HostTests, tools/tests/cockpit-e2e. NightShift: F53/F55 (server/workflow.mjs, web/flow.js). Предпросмотра очереди нескольких задач нет (Wave REQ-002).
- **End-to-End QA.** MarkView: Models/QA, Views/QA, tools/tests/qa-playwright-export/*, qa-web-fault-tests.sh. NightShift: F62/F63 (web/work.js). Исполнителя веб- и API-сценариев нет.
- **Discussions.** MarkView: Models/Discussion, Resources/Editor/discussion.html, js/markview-discussion.js. Тесты: DiscussionStoreChecks, BugDiscussionHostTests. NightShift: модуля обсуждений нет (server/work.mjs только упоминает обсуждение).
- **Files, Docs, Prototype и UI Preview.** MarkView: js/markview-document-files.js (тест tools/tests/document-files.test.js), Models/Prototype, Models/UIStudio, js/markview-ui-studio-*.js. NightShift: web/markdown.js. Просмотра файлов на ревизии нет.
- **Git, CI и Deployments.** MarkView: Models/Git, Views/Git, Models/Deployments, Views/Deployments, js/markview-deployment-model.js. NightShift: executor/git.mjs, server/github.mjs, server/delivery.mjs ci(), F64/F65.
- **AI Usage.** MarkView: MarkViewCore UsageLedger*.swift, UsageSessionLog.swift (тест UsageLedgerTests). NightShift: server/usage.mjs, web/usage.js, test/usage-dashboard.test.mjs (4c6172c, #99).

### Локальные черновики и `main`
Хранилище MarkView читает `~/github.com/nightshift`: ветка `feat/f06-…` @98d7ee5, 32 коммита позади `main`, 2 впереди. Features: 139 в MarkView, 138 в `main`.
- Изменены, не закоммичены: overview F38, F49, F92 (суффикс названия « · Wave 1 pilot», updated 2027-01-01) и scripts/check-backlog.mjs (допускает суффикс « · Wave N pilot»). Скрипт из `main` на этих черновиках падает (AssertionError, F38). Локальный скрипт проходит: 78 features, 1079 links. В CI скрипт не запускается: checks.yml гоняет только test/*.test.mjs.
- Не отслеживаются: docs/features/wave-1-nightshift-dogfood/ (overview, REQ-001, REQ-002), F38 references/SRC-002, F49 references/SRC-002, F49 requirements/REQ-004, F92 references/SRC-001.
- Закоммичено только в ветке F06: статус F06 in-progress (в `main` backlog) и раздел F06 в tasks/todo.md.
- Остальные карточки docs/features в ветке F06 и в `main` совпадают.
- На этом шаге ничего не переименовано и не перенесено. При переносе сохранить MarkView Titles и проверить правку check-backlog.mjs всеми проверками.

### Безопасный рабочий каталог
`~/github.com/nightshift-wave1` (git worktree), ветка `feat/wave-1-nightshift-dogfood` от `4cad6e8`, изменений 0. Окно MarkView привязано к `~/github.com/nightshift`: правки карточек через MarkView попадают туда, а код — в worktree.

### Пробелы и блокеры волны
1. В репозитории нет ни одного issue. Реальное issue для пилота нужно создать.
2. Подтверждён один участник. Для живой приёмки нужны второй аккаунт и второй физический Mac (ответственный — владелец).
3. GitHub не требует одобрения для merge (обязательных одобрений 0), поэтому подтверждение вторым участником нужно фиксировать процедурой или в NightShift.
4. PR #92: конфликт в web/workspace.js и дубль миграции 037.
5. Работа #102 не привязана к карточкам строками `Feature:`.
6. В MarkView нет окружений (доказательства F110).
7. У Wave 1 нет HTML-превью, все требования draft.

### Codex · 2027-01-01

### Wave 1 · Проект переноса инструментов и уточнение Cockpit

Полная спецификация для реализации находится в `~/github.com/nightshift-wave1/docs/architecture/wave-1-markview.md` на ветке `feat/wave-1-nightshift-dogfood`. Файл пока локальный, его нужно включить в PR вместе с документацией волны. Источник MarkView `1f99a29956f132d3f1acf76708c2b69495e5ac4f` совпадает с просмотренной ревизией. Основа NightShift — удалённый main `4cad6e81d00e45a9aba93738b546e7a112442dce`. В документе зафиксированы 11 карточек, 37 исходных файлов MarkView, 36 файлов проверок и 3 файла лицензии, уведомлений и состава зависимостей.

**Уточнение владельца для REQ-002.** Внешний план идёт последовательно. Каждый шаг может быть обычной задачей или задачей, которая выполняет собственный workflow. Пример — «Согласовать → Реализовать фичу → Проверить PR». Внутри «Реализовать» выполняются write-code → code-review → test. Замечание ревью или упавший тест возвращают задачу к write-code с причиной и логом. После нового коммита ревью и проверки проходят заново. Следующий внешний шаг ждёт успешного завершения вложенного workflow.

**Предлагаемая реализация.** Раскрывать шаг прямо в плане до графа, номера итерации, SHA и журнала. Фиксировать версию workflow, параметры, полномочия, лимит и связь с дочерним запуском. Родитель не занимает слот Mac во время ожидания. В main уже есть ограниченные возвраты review/check → implement (1–5 исправлений на ребро, server/graph.mjs и server/workflow.mjs). На исчерпании лимита показать причину, повтор или изменение плана. При восстановлении продолжать тот же дочерний запуск с сохранением истории и затрат.

**Отдельный worktree на каждую фичу.** Сохранить привязку проект + репозиторий + фича (или самостоятельный work item) к Mac, ветке, рабочей копии, base и последнему checkpoint. Переиспользовать F53/F55/F58, executor/git.mjs createWorktree/continueWorktree и локальный журнал. Один писатель. Правки и повторы продолжают ветку фичи. Ревью, тест и X-Ray видят её точный SHA. При расхождении HEAD или чужих изменениях остановиться без перезаписи. Проверка по CockpitDeliveryProbe.swift и CockpitUnattendedReliabilityPauseResumeTests.swift — две фичи в одном репозитории, разные деревья, возвраты и перезапуск внутри первой, исходный checkout и вторая фича не изменены.

**Общий рабочий стол.** Сайт Project → Overview и Mac This computer → Open Cockpit в самом приложении используют единые компоненты, маршруты F33 и предложенный web/project-scope.js. Сейчас Open Cockpit открывает внешний браузер. Для Mac нужен отдельный вход участника и ограниченный транспорт IPC. Подключение компьютера не заменяет права участника. Каждое чтение проверяет проект, источник и видимость результата. Данные кода закреплены за projectRepositoryId и полным SHA.

- **X-Ray и PR X-Ray.** Перенести анализ связей, проверку цитат base/head и JS-проекции. Личные настройки и история. Допуск F06/F23 только на анализ выбранного repo с повторной проверкой перед чтением и блокировкой очереди после отзыва. На двух Mac сверить цепочки и инициатора. Отдельный режим без модели. Дерево каталогов только в Structure.
- **Audit и Review.** Из карты и PR к diff, подтверждённым и нерешённым связям и замечанию с точным источником в задаче.
- **Cockpit.** Из Work items через предпросмотр в последовательную очередь. Две карточки, один контролируемый сбой, журнал и выборочный повтор без дублей.
- **End-to-End QA.** Из критерия к сохранённому веб- или API-сценарию, отчёту по шагам и повтору. Из ошибки к багу или Playwright-регрессии.
- **Discussions.** Из проекта и карточки к решению, открытому вопросу и одной связанной задаче из сообщения.
- **Files, Docs, Prototype и UI Preview.** Из репозитория к файлу и Markdown на SHA, из карточки к изолированному HTML и сравнению двух снимков тестового приложения. F111 включается отдельно.
- **Git, CI и Deployments.** Выборочный импорт F38 с защитой от дублей между аккаунтами. В F92 сверять head repo, ветку, SHA, фактические review, NightShift CI и merge в GitHub. Зафиксировать подтверждение второго участника и закрытие issue. В F110 отдельно сверить фактический SHA, здоровье и лог.
- **AI Usage.** Из Usage и задачи сверить общие и проектные разрезы, инициатора, Mac и фактический расход. Повтор записи не увеличивает итог. Неизвестное значение не равно нулю.

При переносе сохранить полный MIT MarkView (Copyright (c) 2026 Boris), дополнить web/NOTICES.txt и уведомления поставок Mac и исполнителя, проверить сторонние зависимости отдельно. Выполнены только исходные JS-проверки MarkView xray-projections и document-files. Реализация и приёмка на сайте и Mac остаются отдельными шагами.

### Antigravity · Cockpit шаг 3 «Собрать рабочий стол и доставку» · 2027-01-01

### Шаг 3 выполнен (ветка `feat/wave-1-nightshift-dogfood`, база `4cad6e8`)

- **Статусы и превью MarkView:** созданы и привязаны статические HTML-превью `docs/features/wave-1-nightshift-dogfood/preview/index.html` и `docs/features/a-change-is-delivered-as-a-pull-request/preview/index.html`. Сессия `cockpit-step-3-antigravity` привязана, карточки `wave-1-nightshift-dogfood`, `f38-github-and-jira-synchronization` и `a-change-is-delivered-as-a-pull-request` переведены в `in-progress` по разрешённому переходу. Существующие Title, ID и связи сохранены.
- **Коммиты в `~/github.com/nightshift-wave1` (`feat/wave-1-nightshift-dogfood`):**
  - `31cf81b4bb08e00fbbc9d1531ac0a1e7e1d0151a` — перенесена архитектурная спецификация `docs/architecture/wave-1-markview.md` (`Feature: wave-1-nightshift-dogfood`).
  - `3b6f8625db1f45b77cec82caddd0c7f67d4eba67` — готовность проекта на сайте и Mac, компактный рабочий стол, импорт GitHub issues (F38) и верифицированная доставка PR/CI/merge (F92) (`Feature: wave-1-nightshift-dogfood`, `Feature: f38-github-and-jira-synchronization`, `Feature: a-change-is-delivered-as-a-pull-request`).
- **Переиспользованные исходники MarkView (`1f99a29956f132d3f1acf76708c2b69495e5ac4f`):**
  - `MarkView/Models/Git/GitHubClient+Issues.swift` → `server/github.mjs` (`listIssues`, `issue`), `server/work.mjs` (`extractChecklistCriteria`, `listGitHubIssues`, `previewGitHubIssue`, `importGitHubIssue`).
  - `MarkView/Models/Git/GitHubClient+PullRequests.swift` и `MarkView/Models/Git/GitHubClient+Actions.swift` → `server/github.mjs` (`pullRequestReviews`, `commitChecks`, `parseClosingIssues`), `server/delivery.mjs` (`attachPullRequest`, `syncPullRequest`, `confirmMerge`, `evaluateGitHubChecks`).
- **Ключевые файлы в NightShift:** `db/migrations/038_wave1_issues_and_delivery.sql`, `server/workbench.mjs`, `server/github.mjs`, `server/work.mjs`, `server/delivery.mjs`, `server/access.mjs`, `server/app.mjs`, `server/tasks.mjs`, `server/project-members.mjs`, `web/project-scope.js`, `web/workspace.js`, `web/work.js`, `web/icons.js`, `web/style.css`, `executor/cli.mjs`, `desktop/src-tauri/src/main.rs`, `desktop/ui/index.html`, `desktop/ui/app.js`, `desktop/ui/style.css`, `test/wave1-workbench-delivery.test.mjs`.
- **Проверки (на коммите `3b6f862`):**
  - `node desktop/share.mjs` + `cargo check --quiet` (desktop/src-tauri): OK.
  - `node --check desktop/ui/app.js web/workspace.js web/work.js web/project-scope.js`: OK.
  - `node scripts/check-backlog.mjs` (в `~/github.com/nightshift`): OK (78 features, 68 previews, 1080 links).
  - 14 файлов интеграционных и модульных тестов (`wave1-workbench-delivery`, `access`, `project-members`, `navigation`, `projects`, `cycle`, `ci`, `git-publish`, `github-connection`, `schema`, `web`, `web-modules`, `authorship`, `orchestration`): **91/91 passed, 0 failed**.
- **Оставшееся для следующих шагов:** PR в GitHub ещё не открыт и ветка не запушена (по решению супервизора), живой пилот с реальным GitHub issue и вторым физическим Mac, визуальные скриншоты 1440/1024/390 и окна Mac — в следующих шагах плана.

### Antigravity (Step 4) · 2027-01-01

**Шаг 4 (Персональный X-Ray и узкий допуск F06/F23) выполнен локально:**
- Коммит: `f3af615d65789681105b7374e721f32fea070df1` в `~/github.com/nightshift-wave1` (`feat/wave-1-nightshift-dogfood`, от `main @4cad6e81d00e45a9aba93738b546e7a112442dce`, 34 файла, +8315 / -61, без push и PR).
- Привязки `Feature:`: `f49-x-ray-component-map-and-source-navigation`, `f06-permission-templates-and-resource-boundaries`, `f23-optional-idle-capacity-lending`, `wave-1-nightshift-dogfood`.
- Источник переноса: MarkView `@1f99a29956f132d3f1acf76708c2b69495e5ac4f` (MIT, `executor/xray/NOTICES.txt`, `web/NOTICES.txt`).
- Сверка PR #92: применимые части F06 перенесены поверх актуального `main` с миграцией `039_wave1_xray_and_grants.sql` вместо конфликтующей `037`.
- Проверки на `f3af615`: 18 наборов `node scripts/test.mjs` — **101/101 passed** (`xray-engine`, `wave1-xray-grants`, `project-permissions`, `access`, `wave1-workbench-delivery`, `navigation`, `project-members`, `projects`, `schema`, `web`, `web-modules`, `usage-dashboard`, `authorship`, `cycle`, `orchestration`, `ci`, `git-publish`, `github-connection`), `node desktop/share.mjs`, `cargo check --quiet`, `node --check`.
- Обновлены карточки MarkView: F49 → `in-progress`, F23 → `in-progress`, F06 остаётся `in-progress`. (Примечание: `wave-1-nightshift-dogfood` ранее переведена MarkView в `done` по допрогонному #102; фактическая доставка в `main` и живая приёмка выполняются на следующих шагах.)

### Antigravity (Step 5) · 2027-01-01

Шаг 5 плана («Подключить инженерные инструменты проекта») выполнен. Локальный коммит в worktree `~/github.com/nightshift-wave1` (ветка `feat/wave-1-nightshift-dogfood` от `main @4cad6e8`, без push/PR по указанию супервизора):
- Коммит: `7c6da59b642fd999f53b424212b8c155b9c4e0a5` (52 файла, +8919 / -134), строки `Feature: wave-1-nightshift-dogfood`, `Feature: where-the-project-runs-environments-status-and-logs`, `Feature: a-browser-the-agents-drive`.
- Опорный SHA MarkView: `1f99a29956f132d3f1acf76708c2b69495e5ac4f` (MIT-уведомления сохранены в `web/NOTICES.txt`).

Подключённые поверхности (работают со штатного рабочего стола на сайте И во встроенном Project Workspace приложения Mac Tauri поверх строгого IPC-only CSP):
1. **Copilot Cockpit** (`server/cockpit.mjs`, `server/workflow.mjs`, `executor/runner.mjs`, `web/cockpit.js`): редактируемый последовательный план с валидацией циклов/лимитов ремонта 1–5, выбор готовых задач, Launch Preview (аккаунт, свой Mac, агент, бюджет, `concurrency = 1`, отказ одолженного X-Ray Mac), идемпотентный запуск пилотной очереди по одной задаче, вложенные опубликованные workflow (`write-code → code-review [detached read-only] → test` с циклом ремонта и изолированными `feature_workspace`), pause/resume/stop, выборочный повтор сбойного шага без дублирования успешных шагов.
2. **Discussions** (`server/discussions.mjs`, `web/discussions.js`): проектные и задачные ветки, неизменяемые сообщения, решения и открытые вопросы без фоновых Git-задач, атомарная идемпотентная конвертация сообщения в `work_item` с обратной ссылкой, отзыв доступа (404) при выходе из проекта.
3. **End-to-End QA · F111** (`server/qa.mjs`, `executor/qa-worker.mjs`, `shared/qa-exporter.mjs`, `web/qa.js`): версионируемые web/API-сценарии, opt-in браузер выключен по умолчанию, allowlist на редиректах, редактирование заголовков/секретов, сверка полного SHA, идемпотентный баг строго в проекте запуска (409 при чужом проекте), повтор после исправления и экспорт автономного Playwright-пакета с проверкой `SECRET_LEAK`.
4. **Files/Docs (SHA), Safe HTML Prototype & UI Preview · F111** (`server/files.mjs`, `executor/files-worker.mjs`, `shared/document-files.mjs`, `shared/markdown-chunker.mjs`, `shared/visual-diff.mjs`, `web/files.js`): дерево, поиск и чтение blob на точном полном SHA с игнорированием грязного рабочего дерева, отказом `../`/`.git`/`.env`/секретов и одолженного X-Ray Mac; Markdown с относительными изображениями из того же дерева; изолированный HTML-прототип (`sandbox="allow-scripts"`, без `allow-same-origin`); UI Preview на allowlist и попиксельный визуальный diff before/after.
5. **Git, CI & Deployments · F110** (`server/deployments.mjs`, `executor/deployments-worker.mjs`, `shared/deployment-verification.mjs`, `server/workbench.mjs`, `web/deployments.js`, `web/workspace.js`): именованные окружения, строгий полный SHA, `SmokeChecks` без маскирования прошлым успехом, ограниченные редактируемые логи и показ в контексте строки рабочего стола.
6. **AI Usage** (`server/usage.mjs`, `web/usage.js`, `web/work.js`, `server/workbench.mjs`): общий (`#/usage`) и проектный (`#/projects/:project/usage`) срезы с доступом участникам проекта, монотонная дедупликация `deduplicateAttempts`, `workType`, блок статического X-Ray с 0 токенов/вызовов, инициатор/Mac/длительность/расход в запуске и строке рабочего стола.
7. **Mac Tauri Embedded Project Workspace** (`executor/site-session.mjs`, `executor/cli.mjs site`, `desktop/src-tauri/src/main.rs`, `desktop/src-tauri/tauri.conf.json`, `desktop/share.mjs`, `desktop/ui/workspace-host.js`, `desktop/ui/index.html`, `desktop/ui/shell.js`, `desktop/ui/app.js`, `desktop/ui/style.css`): отдельная пользовательская сессия `desktop-session.json` (`0600`) через явное подтверждение в браузере (одного pairing недостаточно — отказ 401), 5 типизированных Rust IPC-команд `site_*`, IPC-only CSP без прямого `fetch` из WebView, все поверхности Wave 1 открываются и работают прямо в окне Mac.

Проверки на коммите `7c6da59`:
- `node desktop/share.mjs && (cd desktop/src-tauri && cargo check --quiet)` — OK.
- `node --check` по всем 38 новым и изменённым JS/MJS файлам — OK.
- `node scripts/test.mjs` по 21 набору (включая `wave1-markview-ports`, `wave1-engineering-tools`, `access`, `navigation`, `web`, `web-modules`, `usage-dashboard`, `orchestration`, `cycle`, `recovery`, `wave1-workbench-delivery`, `wave1-xray-grants`, `xray-engine`, `project-permissions`, `project-members`, `projects`, `schema`, `authorship`, `ci`, `git-publish`, `github-connection`) — **121/121 passed, 0 failed**.
- `node scripts/check-backlog.mjs` в `~/github.com/nightshift` — OK.
- F110 и F111 переведены в `in-progress` с привязанными `preview/index.html`; `wave-1-nightshift-dogfood` сохраняет автоматический статус `done` из шага 3 (реальный код ветки `feat/wave-1-nightshift-dogfood` ещё не запушен и не смержен в `main`).

Остаток на следующие шаги: полировка UI и скриншоты сайта (1440/1024/390 px) и Mac, push/PR/обязательный CI/merge в `main`, живая приёмка на двух физических Mac и двух аккаунтах и сквозной прогон реального GitHub issue NightShift.

### Agent · 2027-01-02

## Промежуточная сводка Wave 1 после шага 8 (исправление дефектов приёмки)

**Итоговый проверенный кандидат Wave 1:**
- Ветка: `feat/wave-1-nightshift-dogfood` (локальный worktree `~/github.com/nightshift-wave1`, не запушена, PR не открыт, `main` не изменялся — по решению супервизора).
- Ревизия: **`b9e3804c2baf5a5f63c182b266ce7c84c02d56f8`** (tree `d07a2b742a565eb3f680916208ae8d4c9a83183b`), 21 коммит поверх `origin/main` `4cad6e81d00e45a9aba93738b546e7a112442dce`, рабочее дерево чистое.
- Исходник переноса MarkView: `1f99a29956f132d3f1acf76708c2b69495e5ac4f`.
- Артефакты и журналы: `.nightshift/stand-b9e3804/` (Docker-образ `nsw1-candidate-web:b9e3804c2baf5a5f63c182b266ce7c84c02d56f8`, пакет Mac `artifacts/NightShift.app` + `NightShift-macOS.zip`, `provenance.json`, `REPRODUCE.md`, `logs/`, `shots/`).

### Проверки на `b9e3804c2baf5a5f63c182b266ce7c84c02d56f8`
- **4 свежих CI-шарда** (каждый в новом чекауте после `npm ci`, без `desktop/ui/shared`): **453 теста — 448 passed, 0 failed, 5 skipped** (шард 1: 132/132; шард 2: 110/110 + 5 skip Linux/Seatbelt; шард 3: 91/91; шард 4: 115/115).
- **Сборка Mac (`candidate.sh mac`):** чистая и повторная поверх устаревшего `ui/node_modules` — exit 0, `codesign --verify --deep --strict` — OK; бинарник без подписи `ae96da5b…`, подписанный `c50adbee…`, zip `57a8e741…`.
- **Сайт и provenance (`candidate.sh site provenance entrypoints`):** `release.mjs verify` — OK; `/api/version` = `b9e3804…`; `/api/health` = `{"ready":true}`; 36/36 модулей и стилей отдаются; `provenance.json ok: true` — **271/271** файлов образа и **61/61** файлов пакета Mac побайтно равны дереву Git; установленный `/Applications/NightShift.app` (pid 60918, executor 61293) и `~/.nightshift` не затронуты.
- **Проверка дефектов и UI на живом стенде (`verify-step8.mjs`, `logs/step8-verify.jsonl`):** все 11 дефектов шага 7 (`BUG-022`..`BUG-032`) подтверждённо исправлены; сняты обновлённые скриншоты сайта (`1440`, `1280`, `1200`, `1024`, `820`, `390`, открытый лог, Cockpit, X-Ray ошибка clone, offline, tabs `1024`/`390`, реальные `1024×600` UI Preview before/after/diff) и **реальное окно Mac-приложения с Project Workspace** (`shots/mac-window-workspace.png`, `920×680`, запущено через `--open-workspace` в изолированном `NIGHTSHIFT_HOME` со штатной тестовой сессией — блокер шага 7 по окну Mac снят).
- **Бэклог MarkView (`node scripts/check-backlog.mjs`):** OK (78 features, 68 previews, 1082 links).

### Статусы дефектов Wave 1 (все 15 исправлены на `b9e3804`, статус `in-review` до merge в `main`)
| Баг | Серьёзность | Коммит(ы) | Статус MV | Проверка на `b9e3804` |
| --- | --- | --- | --- | --- |
| `BUG-018` | high | `f040a5c` | `in-review` | Чистая и повторная Tauri-сборка Mac (exit 0), `uiHasNodeModules: false` |
| `BUG-019` | high | `076604d` | `in-review` | `release.mjs verify`, 36/36 модулей в Docker-образе, 271/271 файлов |
| `BUG-020` | high | `29b061d` | `in-review` | Линт BUG-014 и `STRAY_TEXT` = `[]` на web и Mac |
| `BUG-021` | high | `5c6d569` | `in-review` | 4 свежих CI-шарда без `desktop/ui/shared`: 0 ошибок |
| `BUG-022` | high | `b194871` | `in-review` | Title ≥ 268 px в таблице (1440..820) и 322–528 px в карточках (390/1024), 0 обрезанных чипов, 0 drift |
| `BUG-023` | medium | `f43eb4b` | `in-review` | На 390 px Start и все кнопки `.ws-top` внутри экрана (`offRight=[]`, `mainOverflow=0`) |
| `BUG-024` | medium | `72d4415` | `in-review` | 4 одновременных старта с одним `Idempotency-Key` → `[200,200,200,201]` (Cockpit, X-Ray, QA) |
| `BUG-025` | medium | `88dab6d` | `in-review` | Нет `madeParent`; реальная ошибка GitHub отображается в X-Ray (`site-xray-prepare-failed-1440.png`) |
| `BUG-026` | medium | `e40814a`, `6e0d904` | `in-review` | Двойной клик Prepare создаёт ровно 1 `repository_request` (`[201,200]`) |
| `BUG-027` | high | `20946de`, `58d71ea` | `in-review` | Реальные 1024×600/1280×800 CDP-скриншоты, pixel diff (`4067` px), 0 px на HTML-комментарий, console errors, allowlist, fail-closed без браузера |
| `BUG-028` | low | `f475705` | `in-review` | Все копии готовы без рабочей папки → `nextAction = ready` (`Import GitHub issue`) |
| `BUG-029` | low | `5861efc` | `in-review` | Повтор `blocked`-шага Cockpit → HTTP 409 и 0 лишних строк |
| `BUG-030` | low | `0286547` | `in-review` | Зазор 8 px между номером и заголовком, выравнивание чипов (`spread=0` на 25 строках) |
| `BUG-031` | low | `5aa6fc2`, `eadebff` | `in-review` | Видимый фокус на всех 45 Tab-остановках включая `<select>`; Import issue фокусирует поиск и закрывается по Escape |
| `BUG-032` | low | `6b9d1fa`, `b9e3804` | `in-review` | Офлайн-переход показывает экран «AI Usage is unavailable offline» и автовосстанавливается; вкладки не обрезают активный `×` на 1024/390 |

### Промежуточная сводка по всем 11 карточкам карты Wave 1
| Карточка (MarkView Title) | Статус MV | Факт Wave 1 на `b9e3804` | Ссылки / PR / Доказательства | Граница пилота, незакрытый остаток, причина, ответственный и следующее действие |
| --- | --- | --- | --- | --- |
| **Wave 1 · NightShift Dogfood** (`wave-1-nightshift-dogfood`) | `in-progress` | Код, Mac-пакет, UI-приёмка (1440/1024/390 + Mac) и все 15 багов готовы на локальном `b9e3804` | `b9e3804`, 4 шарда (453 теста, 0 fail), `provenance.json`, `shots/*`, `mac-window-workspace.png`, `preview/index.html` | *Незакрыто:* push/PR, обязательный `NightShift CI` на GitHub, реальное issue NightShift, второй участник и второй физический Mac, merge в `main`, проверка боевого сайта/Mac на итоговом SHA. *Причина:* ограничения шага 8 + внешние предпосылки пилота. *Ответственные:* владелец проекта (issue, второй участник/Mac, merge), шаг живого пилота (PR/CI/сквозной прогон). *Действие:* запушить ветку, открыть PR, пройти живой пилот. |
| **The project workspace on the site** (`the-project-workspace-on-the-site`) | `done` | Ранее доставлена в `main`; расширена компактной очередью, готовностью и панелью деталей в `b9e3804` | [PR #53](https://github.com/t-boris/nightshift/pull/53) (merged в `main`); `b9e3804` + UI-снимки 1440/1024/390 + Mac | Базовая карточка закрыта в `main`; расширения Wave 1 ждут merge ветки Wave 1. |
| **P2.02 · F33 Addresses and tabs for every screen** (`f33-activity-tabs-and-project-selection`) | `done` | Ранее доставлена в `main`; сохранена совместимость, улучшены `#tabs` и офлайн (`BUG-032`) | [PR #79](https://github.com/t-boris/nightshift/pull/79) (merged в `main`); `test/navigation.test.mjs` (11/11), `site-tabs-{1024,390}.png` | Базовая карточка закрыта в `main`; правки Wave 1 (`BUG-032`) ждут merge ветки Wave 1. |
| **P2.23 · F38 GitHub issues and work items · Wave 1 pilot** (`f38-github-and-jira-synchronization`) | `in-progress` | Объём Wave 1 реализован и проверен на стенде (`b9e3804`, `BUG-028`/`BUG-031`) | `3b6f862`..`b9e3804`, 12/12 стенд + `test/wave1-workbench-delivery.test.mjs` | *Граница:* импорт/повторный импорт выбранного GitHub issue (Jira и автосинхронизация вне Wave 1). *Остаток:* импорт реального issue NightShift и merge в `main`. *Причина:* 0 issues в `t-boris/nightshift`, нет push/PR. *Ответственные:* владелец (создать issue) + шаг живого пилота. *Действие:* создать issue и импортировать его на боевом/пилотном стенде. |
| **P2.24 · F92 A change is delivered as a pull request · Wave 1 pilot** (`a-change-is-delivered-as-a-pull-request`) | `in-progress` | Объём Wave 1 реализован и проверен на стенде (`b9e3804`); публикация ветки уже в `main` (#102) | [PR #102](https://github.com/t-boris/nightshift/pull/102) (без `Feature:`), `3b6f862`..`b9e3804`, 34/34 на поддельном GitHub, `preview/index.html` | *Граница:* проверка PR/ветки/SHA, ревью/CI, подтверждение 2-м участником, merge/закрытие issue (авто-открытие PR и ревью-комментарии вне Wave 1). *Остаток:* реальный GitHub PR, реальный `NightShift CI`, подтверждение 2-м участником (защита `main` требует 0 одобрений — фиксировать процедурой), merge. *Ответственные:* владелец + второй участник + шаг пилота. |
| **P4.04 · F49 Project map checked against the code · Wave 1 pilot** (`f49-x-ray-component-map-and-source-navigation`) | `done` **(расхождение: авто-`done` от допрогонного PR #102)** | Код Wave 1 на локальном `b9e3804`, в `main` не смержен; `BUG-024`/`025`/`026` исправлены | `f3af615`..`b9e3804`, MarkView @ `1f99a29`, `test/xray-engine.test.mjs`, `test/wave1-xray-grants.test.mjs`, `site-xray-prepare-failed-1440.png` | *Граница:* персональный статический X-Ray/PR Impact/Audit/Review с 0 токенов (расширенные языки и история в Wave 5). *Остаток:* merge в `main` и живой парный прогон одного SHA на 2 физических Mac и 2 реальных аккаунтах. *Причина:* статус авто-`done` по #102 не отражает незамёрженную ветку Wave 1; нужен 2-й физический Mac и 2-й аккаунт. *Ответственные:* владелец + второй участник + шаг пилота. |
| **P2.12 · F06 What stays with the owner of a computer** (`f06-permission-templates-and-resource-boundaries`) | `done` **(расхождение: авто-`done` от допрогонного PR #102)** | Код Wave 1 + база черновика #92 (конфликт 037→039 решён) на локальном `b9e3804`, не в `main` | Черновик [PR #92](https://github.com/t-boris/nightshift/pull/92) (`CONFLICTING`), `f3af615`..`b9e3804`, `test/project-permissions.test.mjs`, `test/access.test.mjs` | *Граница:* границы владельца Mac, Activity, узкий `code.analyze.read` (шаблоны для общих задач агентов в Wave 2). *Остаток:* merge в `main`, закрытие устаревшего черновика PR #92, живая проверка на 2 Mac. *Причина:* авто-`done` от #102 до слияния реального кода F06. *Ответственные:* владелец + шаг пилота. |
| **P2.16 · F23 Lend a computer to the project within a limit** (`f23-optional-idle-capacity-lending`) | `in-progress` | Узкое одалживание `code.analyze.read` на локальном `b9e3804`, не в `main` | `f3af615`..`b9e3804`, `test/wave1-xray-grants.test.mjs`, `test/wave1-engineering-tools.test.mjs` | *Граница:* только `code.analyze.read` на 1 репозиторий без shell/токенов (полное одалживание с квотами в Wave 2). *Остаток:* перенос `DEC-001` в требования, merge в `main`, живая проверка на 2 физических Mac. *Ответственные:* владелец (требования + 2-й Mac) + шаг пилота. |
| **P3.22 · F110 Where the project runs, with environments, status and logs** (`where-the-project-runs-environments-status-and-logs`) | `done` **(расхождение: авто-`done` от допрогонного PR #102)** | Код Wave 1 на локальном `b9e3804`, не в `main`; `BUG-028` исправлен | `7c6da59`..`b9e3804`, MarkView @ `1f99a29`, `preview/index.html`, `test/wave1-engineering-tools.test.mjs` | *Граница:* read-only окружения, точный SHA, `/api/version` + `/api/health` без маскирования, ограниченные логи (управление деплоями в Wave 4). *Остаток:* настройка реального окружения (в MarkView Deployments окружений нет), merge в `main`, проверка боевого сайта на итоговом SHA. *Ответственные:* владелец + шаг пилота. |
| **P3.23 · F111 A browser the agents drive** (`a-browser-the-agents-drive`) | `done` **(расхождение: авто-`done` от допрогонного PR #102)** | Код Wave 1 на локальном `b9e3804`, не в `main`; `BUG-027` (реальные CDP-скриншоты) и `BUG-024` исправлены | `7c6da59`..`b9e3804`, `preview/index.html`, `preview-capture-{before,after,diff}-1024x600.png`, `test/wave1-engineering-tools.test.mjs` | *Граница:* opt-in E2E QA, реальный захват UI Preview + pixel diff, sandboxed HTML-прототип (интерактивная студия в Wave 4). *Остаток:* merge в `main`, сквозной QA-прогон реального пилотного issue; Playwright CLI на Mac для исполнения экспортированного пакета не установлен. *Ответственные:* владелец + шаг пилота. |
| **P2.31 · F78 Qualification on real computers and agents** (`f78-end-to-end-f17-release-qualification`) | `backlog` | Вне объёма Wave 1 (отдельная самостоятельная карточка квалификации P2) | Не изменялась | *Граница:* не входит в Wave 1. *Ответственный:* владелец / последующий этап P2 после Wave 1. *Действие:* планировать отдельно после закрытия Wave 1. |

### Открытые блокеры для следующего шага (живой пилот и доставка)
1. **Push / PR / обязательный GitHub CI / merge в `main`:** все 21 коммитов Wave 1 (включая `BUG-018`..`BUG-032`) находятся локально в `feat/wave-1-nightshift-dogfood` (`b9e3804`), не запушены (ограничение шагов 3–8). Перевод `BUG-018`..`BUG-032` и карточек в `done` возможен только после слияния в `main` и прохождения `NightShift CI`.
2. **Внешние предпосылки живого пилота (ответственный — владелец):** создать реальное GitHub issue в `t-boris/nightshift`, подготовить второй реальный аккаунт и второй физический Mac с допуском владельца, зафиксировать процедурой подтверждение merge вторым участником (GitHub branch protection требует 0 одобрений), закрыть/заменить устаревший черновик PR #92.
3. **Расхождение авто-`done` в MarkView:** F49, F06, F110 и F111 переведены MarkView в `done` по допрогонному PR #102; фактическая доставка их кода Wave 1 наступит только после слияния `b9e3804` (или его потомка) в `main`.
4. **Вопрос владельцу (не баг, с шага 7):** в Cockpit `pause`/`resume`/`stop` доступны любому участнику проекта, а `retry` шага — только инициатору (требует подтверждения владельца, если нужна симметрия).
5. **Черновики документации в `~/github.com/nightshift`:** папка `wave-1-nightshift-dogfood` и правки `scripts/check-backlog.mjs` лежат на рабочей ветке F06 (`@98d7ee5`) и не перенесены в `feat/wave-1-nightshift-dogfood` (не затрагивались).

### Claude Code (Cockpit step 9) · 2027-01-02

## Live pilot readiness, checked 2027-01-02 ~00:40-01:05 UTC: NOT READY, blocked on owner-side items

Verified against GitHub, the production site https://nightshiftdev.app (read-only, through the owner's signed-in browser session) and the local Mac. Nothing was merged or deployed. No access was changed and no credential was configured.

### Ready

- **Repository rights.** `t-boris` has ADMIN on `t-boris/nightshift`; `gh` is signed in with the repo and workflow scopes. `main` is protected: required check `NightShift CI` (strict), 0 approving reviews, `enforce_admins` on.
- **Candidate published.** Pull request #104 (non-draft), head `a250173c9356b260e6ec1e32525e1901c047dff7` = acceptance-tested `b9e3804` + one BUG-033 commit, 25 commits over `main` `4cad6e8`. GitHub run 53225541313: Integration tests 1/4..4/4, macOS app build and `NightShift CI` all passed; merge state CLEAN. The first run on `b9e3804` (53224891244) had failed in the Mac build: BUG-033 (in-review), fixed in `a250173` on the owner's and supervisor's approval.
- **Pilot issue.** #103 "Show the build revision in the packaged Mac app and its bundled CLI" (enhancement, 8 acceptance criteria). It is a confirmed gap from step 6 and is needed for the criterion "site and Mac app checked on the final revision". It is the only issue the repository has ever had.
- **Draft PR #92** is open, draft and untouched (conflicting with `main`); its content is inside #104 (commit `f3af615`), and #104 says so.
- **This Mac** ("Boris-Studio.local", Mac Studio): paired with the site, executor connected, repository NightShift/nightshift ready, concierge on.

### Blockers: reason, who, what lets the run continue

1. **No second participant.** Production has one account (the owner), project NightShift has one member (the owner), the repository has one collaborator, and there are no pending invitations. *Responsible:* owner. *Continue when:* a second person has their own NightShift account and is invited to project NightShift, and has a distinct GitHub account that the owner has given the access the merge confirmation needs.
2. **No second physical Mac.** The site lists two devices named "Boris-Studio.local", but they are one machine: the older record was revoked 2027-01-01 16:26Z and the same Mac was paired again at 16:44Z (same name, platform and tools). *Responsible:* owner and the second participant. *Continue when:* a different physical Mac is paired to the second participant's account with its own NIGHTSHIFT_HOME and a ready copy of NightShift/nightshift.
3. **No owner consent for Code Analyzer on a named repository.** Production (`main`) has no grant at all. The candidate adds `code.analyze.read` (migration 039). F23 DEC-001 is accepted but is not in the requirements. *Responsible:* the owner of the lending Mac. *Continue when:* the candidate runs on the site and that owner grants `code.analyze.read` for `t-boris/nightshift` on their Mac in Settings > Computers (it is then recorded in Activity).
4. **The site has no GitHub App.** `/api/account/github` answers `configured:false`: `NIGHTSHIFT_GITHUB_APP_ID`, `_SECRET`, `_SLUG` and `_TOKEN_KEY` are not set, so importing #103 on production would answer 503 "GitHub repository access is not configured". *Responsible:* owner (creates the GitHub App and sets the secrets; an agent does not configure credentials). *Continue when:* the variables are set, the site restarted, and each participant has authorized GitHub in Account.
5. **The candidate is not on production.** The site serves `main` `4cad6e8` (`/api/health` ready). F38, F92, X-Ray and the grants exist only in #104. MarkView Deployments has no environments. *Responsible:* owner. *Continue when:* #104 is merged by the procedure below and the owner authorizes the deployment; an environment for https://nightshiftdev.app (probes of `/api/version` and `/api/health`) is added so the final revision can be checked.
6. **Merge confirmation by a second participant is a procedure, not a GitHub rule** (`main` needs 0 approvals). The F92 confirmation (second project member, exact head SHA, green required CI) exists only in the candidate. Proposed record: the second participant opens #104 in the delivery panel on the head SHA, checks the review and CI results, confirms, and only then is the PR merged. *Responsible:* owner decides; the second participant performs it. Open decision: raise `main` to 1 required approval once a second collaborator exists (not changed here).

### Other facts for the next step

- No real model run has been made, and no limit has been approved for one. All automated checks use test executors.
- Leftovers of steps 6-8 still run on this Mac and were not stopped: containers `nsw1-verify` (:4398), `nsw1-candidate-web-1` (:4399), `nsw1-candidate-db-1`, two disposable PostgreSQL containers, and node listeners on :4396 and :4397 (test target and fake GitHub).
- `docs/architecture/wave-1-markview.md` in #104 contains one absolute local path with the owner's macOS user name (`main` has none). Fix it in the separate docs PR.
- The card drafts (status, discussions, previews), BUG-018..BUG-033 cards and the `scripts/check-backlog.mjs` change are still uncommitted in the F06 working tree and are not in #104. They go into a separate docs PR after #104 is merged.
- Open owner question from step 7: in Cockpit any project member may pause, resume or stop a batch, but only the initiator may retry a step.

### Agent (Step 9a) · 2027-01-02

Step 9a, pre-merge verification of PR #104 (2027-01-02, after run start 2027-01-01T20:04:28Z). Nothing was merged or deployed; the step stopped before merge because the owner has not given separate explicit permission.

Verified on exact head a250173c9356b260e6ec1e32525e1901c047dff7 (unchanged since the previous step; PR updatedAt 2027-01-02T00:56:46Z):
- PR #104: OPEN, not draft, base main, mergeable MERGEABLE, mergeStateStatus CLEAN.
- Base is current: origin/main = 4cad6e81d00e45a9aba93738b546e7a112442dce = merge-base; 0 commits behind, 25 ahead. No conflicts.
- Required check "NightShift CI" success, plus Integration tests 1/4, 2/4, 3/4, 4/4 and "macOS app build" all success (run 53225541313, https://github.com/t-boris/nightshift/actions/runs/53225541313).
- Branch protection on main unchanged: required check NightShift CI (strict), 0 required approvals, enforce_admins true.
- PR #92 unchanged: open, draft, head 98d7ee5, 0 comments, updatedAt 2026-12-31T15:29:05Z.
- Issue #103 open (the only issue). Production nightshiftdev.app still serves 4cad6e8 with health ready:true.
- All 25 commits carry a Feature: line (40 lines in total); BUG-018..BUG-033 keys are in the commit subjects, so MarkView can tie the merged work to the cards and to BUG-033.
- Migrations added: 038, 039, 040. None drops, renames, retypes or truncates anything, so they only add (production is at revision 037; the service accepts later revisions, so a rollback stays compatible).
- The only workflow change vs main is the mac-app job (root npm ci plus both lock files cached: BUG-033). checks.yml has no deploy step and Vercel Git deployment is not configured, so a merge does not deploy by itself.
- Merge method: repository allows merge commit, squash and rebase. Recommended: merge commit with --match-head-commit a250173..., as for #91 and #102; it keeps the 25 commits with their Feature: and BUG- lines in main. Squash would fold them into one message.

Not done and why: merge (no owner permission), CI on the resulting main SHA, production authority/migration/rollback/Mac artifact/active-work check (these follow the merge), production deploy (separate owner permission). Statuses were not changed: BUG-033 stays in-review until the fix is in main.

Needed from the owner: (1) explicit permission to merge #104 at a250173c9356b260e6ec1e32525e1901c047dff7 (if the head changes, the permission lapses and verification is repeated); (2) after the merge and a green CI on the new main SHA, a separate permission to deploy that SHA to production nightshiftdev.app.

### Claude Code (Cockpit step 10) · 2027-01-02

## Release of #104 prepared and verified on an isolated stand: READY FOR THE OWNER'S MERGE DECISION. Nothing was merged or deployed.

Checked 2027-01-02 01:08-01:30 UTC, after the run start (2027-01-01T20:04:28Z). No merge, no production deploy, no access to the production database or to personal data, no change to main protection, #92, BUG-033 or any card link or status. Full plan with every command and hash: `RELEASE-PLAN.md` in the stand `~/github.com/nightshift-wave1/.nightshift/stand-a250173` (isolated containers `nsw1-rel*`, removed afterwards; the running stands of steps 6-8, the installed app pids 60918/61293 and `~/.nightshift` were not touched).

### State of #104 (re-checked at 01:08Z and again at 01:29Z by `tools/premerge-gate.sh`, 16 of 16 conditions PASS)
- PR #104 OPEN, not draft, base main, MERGEABLE / CLEAN, head `a250173c9356b260e6ec1e32525e1901c047dff7` (unchanged, updatedAt 2027-01-02T00:56:46Z), 25 commits, 0 behind main `4cad6e81d00e45a9aba93738b546e7a112442dce`. The head tree `300ee84d6d88e0db1b387b10c46e80ccc8874e15` is exactly what a merge commit will contain (`git merge-tree --write-tree` gives the same id, main is an ancestor).
- CI run 53225541313 on the head: NightShift CI, Integration tests 1/4-4/4 and macOS app build all `success`. Protection of main unchanged: NightShift CI (strict), 0 approvals, enforce_admins true. #92 untouched (open, draft, head 98d7ee5, updatedAt 2026-12-31T15:29:05Z). Issue #103 open, the only one. Production serves `4cad6e8`, health 200.
- Versus the tree accepted on steps 7-8 (`b9e3804`) only `.github/workflows/checks.yml` differs (BUG-033: root `npm ci` in the mac-app job). Migrations 001-037 are byte-equal to main; 038-040 only add (593 lines, no DROP, RENAME, TRUNCATE, UPDATE, SET NOT NULL, ALTER TYPE).

### Candidate artifacts, fixed
- Production is a Vercel function, not an image: upload set of 150 of 1154 files (allowlist `.vercelignore`), manifest sha256 `771793260626a251d9905eb2401751f20e79abd8489923ca8c1b6da282f20805`. `.vercelignore`, `vercel.json`, `api/`, `package*.json` are unchanged from main; runtime dependencies are `marked` and `pg` only.
- Site image on the stand `sha256:44d53b9efe24...`, 271/271 files equal the tree. Mac built on the stand (clean + repeated, ad-hoc signed): zip `45a820d7...`, 61/61 resources equal the tree. Mac built by GitHub CI on the head: artifact `NightShift-macOS-ARM64`, zip `4e2eae2d...`, 61/61 resources equal the tree, signature verified, **expires 2027-01-09T00:53:51Z** (main CI will publish a new one for the merge commit). Binaries differ between builds because the build path is embedded (known since step 6).
- Rollback target: production deployment `dpl_GCprgkr2ezv7K3nuWZzhkWKGXYs8` (`4cad6e8`, created 2027-01-01T19:25:13Z, READY, rollback candidate).

### Isolated stand: results (logs in the stand `logs/`)
- Clean schema with the restricted runtime role, twice: revision 40, 40/40 checksums equal the files, the second run changes nothing. Upgrade 37 -> 40 of a database filled by main's own code: 64 tables / 46 rows unchanged in every old column; +24 tables, `project`+1 and `work_item`+3 columns.
- Previous build on the new schema, in the Vercel path (serverless, no switch): health 200, sign-in, old task with its pull request link. The candidate as a serverless function on the same database: 10 new project surfaces answer 200.
- **Release during work in flight, with the previous build and its own executor (the app installed now):** a task waits for an approval (the gate reports `attempts_open=1, tasks_in_flight=1, approvals_pending=1`); previous instance stopped, migration job 37 -> 40, candidate on the same address (0.2 s without a service); the executor reconnected by itself, the same session cookie stayed valid, the approval was answered through the candidate, the task succeeded with one attempt. **Rollback:** the previous build (serverless) ran a task and wrote a project and a work item on schema 40. **Forward again:** the candidate read it all, ran one more task, a second migration run changed nothing; 4 tasks, 4 attempts, 4 model turns, nothing ran twice.
- New Mac app against the previous site (site rolled back after the app was installed): pairing, repository, two tasks, executor restart, all fine.
- Production package emulated from `.vercelignore`: 150 files, `npm ci --omit=dev`, `api/server.js` with `VERCEL=1` as the restricted role on the upgraded database: nothing missing or different versus the tree, health ready, the served commit matches, page and 37 modules/styles 200, sign-in and 10 project surfaces 200.
- The previous build's whole test suite (413 tests) on databases that the candidate had migrated to 40: 400 pass, 5 skipped, 8 fail. The 8 are tests that migrate from an empty database themselves or restore into an empty one (the harness had already migrated it). Without pre-migration they pass 8/8; the 3 `production` ones (stays unready until the job, restricted role, rolled back release after a later migration) also pass 3/3 with the candidate's own migration job. So no incompatibility of the previous build with schema 40 was found.
- `release.mjs verify`, provenance, entry points (packaged app starts and stops, bundled CLI, `migrate.mjs`, `setup-secret.mjs`, health): passed.

### Order of the release (commands in RELEASE-PLAN.md)
1. Owner permission 1: merge the exact head. `premerge-gate.sh` must print ALL CONDITIONS HOLD, then `gh pr merge 104 --merge --match-head-commit a250173c9356b260e6ec1e32525e1901c047dff7` (no `--admin`, no `--auto`, branch kept). Expected: `M^1` = 4cad6e8, `M^2` = a250173, `M^{tree}` = 300ee84d.
2. `postmerge-gate.sh <M>`: parents, tree, main == M and the six check runs of M `success`. Red CI on M means no deploy (no bypass: enforce_admins).
3. Owner permission 2 (separate): deploy of M. Clean checkout of M; identity and upload-manifest check; restore-point branch `pre-wave1-<time>` of Neon `main` (the point-in-time window of this Free plan is only 6 h); read-only active-work gate (counts only; exit 0 quiet, 10 work in flight, 2 cannot tell); migration job with the owner role (`Schema is at revision 40`, each migration atomic with its ledger row under an advisory lock); check that the old build still serves (`4cad6e8`, 200); `vercel deploy --prod` with revision and commit; verify version, health, every module, runtime errors 10-15 min, the gate again.
4. The Mac app is installed only after the site is verified.

### Rollback, in this order
1. `vercel rollback dpl_GCprgkr2ezv7K3nuWZzhkWKGXYs8`, then check version `4cad6e8` and health; forward again with `vercel promote`. 2. No database action: migrations only add and the previous build accepts later revisions on Vercel by itself. 3. Restore from the `pre-wave1-` branch only by the owner's decision (loses everything written since; then `backup.mjs reconcile`). 4. Mac: the new app against the previous site was tested.

### Remaining conditions (owner)
- Explicit permission to merge `a250173c9356b260e6ec1e32525e1901c047dff7` (a changed head voids it and the check is repeated), and after a green CI on the new main SHA a separate permission to deploy it (it covers the restore-point branch, the read-only gate, the migration with the owner role and the deploy).
- Optional, recommended by docs/deployment.md: a rehearsal on the Neon `preview` branch and a Preview deployment (needs the owner's credentials; not done here).
- For the live pilot (#103), not for the release: GitHub App variables `NIGHTSHIFT_GITHUB_APP_ID/SECRET/SLUG` and `NIGHTSHIFT_GITHUB_TOKEN_KEY` (set before the deploy or redeploy afterwards), the second account, the second physical Mac, the Code Analyzer grant. The MarkView Deployments environment for nightshiftdev.app is still not configured.

### Not verified, and why
Vercel's own build and the production variables (needs credentials and a Preview deployment); the production database itself (out of scope, the first contact with real data is the gate and the migration); the restore-point branch, `vercel rollback` and the merge itself (they change production-side state); GitHub's merge commit (predicted by `git merge-tree`, checked after the merge by `postmerge-gate.sh`); real model runs (none, no approved limit).

### Observations, none blocks the release
The previous build's `app.close()` logs `Cannot use a pool after calling end on the pool` from its timers (the candidate adds `Cockpit batches` to that list): shutdown noise in tests, no Vercel instance calls `close()`. `docs/architecture/wave-1-markview.md` in #104 has one absolute local path: fix in a docs PR after the release. The card drafts, BUG-018..033 and `scripts/check-backlog.mjs` are still uncommitted in the F06 working tree. The Vercel CLI here is 54.1.0 (latest 69.12): do not upgrade in the middle of a release. BUG-033 stays in-review until the fix is in main.

### Agent · 2027-01-02

Live pilot #103 — scenario prepared (Cockpit step "Подготовить сценарий живого пилота #103", 2027-01-02 01:31–01:45 UTC, read-only; no participant sign-in, no secret value read, nothing changed on GitHub, Vercel, production, the database or the installed app).

Files (ignored stand folder of worktree ~/github.com/nightshift-wave1, so the #104 head stays a250173): .nightshift/pilot-103/PILOT-103.md (matrix, preconditions, GitHub App set-up, steps P0–P16, F92 order, blockers, unverified list) and .nightshift/pilot-103/preflight.sh (re-runnable read-only check; output logs/preflight-20270102T013909Z.txt).

Confirmed: #103 OPEN and the only issue; #104 OPEN, CLEAN, head a250173c9356b260e6ec1e32525e1901c047dff7, 6/6 checks success; main 4cad6e8; protection NightShift CI strict, 0 approvals (unchanged); only collaborator t-boris (admin), 0 invitations; production serves 4cad6e8, health 200. Candidate reads NIGHTSHIFT_GITHUB_APP_ID (OAuth client ID), NIGHTSHIFT_GITHUB_APP_SECRET, NIGHTSHIFT_GITHUB_APP_SLUG and NIGHTSHIFT_GITHUB_TOKEN_KEY (32 bytes base64, otherwise configured:false silently). Public GitHub reads work without a token (issue 103, PR 104, check-runs → 200; limit 60/h per address). This Mac: NIGHTSHIFT_HOME=~/.nightshift, paired to nightshiftdev.app, connected. Static X-Ray reads the local copy.

Missing: merge and deploy of #104; all four NIGHTSHIFT_GITHUB_* names on Vercel production (names listed only); second participant; second physical Mac; code.analyze.read grant; approved model-run limit. F38: #103 has 8 numbered criteria, the importer reads only "- [ ]" items → 0 of 8 (checked on the real text). This Mac's copy is on exFAT with 1592 untracked AppleDouble files (incl. .git/objects/pack/._pack-*.idx, Git prints "non-monotonic index"), HEAD 8d05e32 behind main, push and required CI not configured.

Roles: P1 = owner (initiator and PR author of the #103 change on M1, lends M1, revokes, merges); P2 = second participant (F92 confirmer; initiator of both X-Ray runs on own M2 and lent M1). Stand executors on this Mac never count as a second physical Mac.

F92 (supervisor decision): the pilot counts only with proof of the order green required CI on exact head H → independent confirm_merge by P2 on H → github_merge_observed with a merge commit whose second parent is H. NightShift does not enforce it (0 approvals; a GitHub merge moves the item to done without confirmation); a "merged without confirmation" mark is an open owner decision. No bug filed, main protection unchanged, #103 text unchanged.

Owner of every remaining action: the owner (B1–B3, B5–B11 in PILOT-103.md), the second participant for B3–B4. Stand results are not live-pilot evidence.

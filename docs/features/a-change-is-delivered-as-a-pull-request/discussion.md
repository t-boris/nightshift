# Discussion — P2.24 · F92 A change is delivered as a pull request · Wave 1 pilot

### Antigravity · Cockpit шаг 3 · 2027-01-01

### Wave 1 pilot · Верифицированная доставка PR, CI, ревью и merge реализована

- **Превью и статус:** создано статическое превью `docs/features/a-change-is-delivered-as-a-pull-request/preview/index.html`, привязано через MarkView, карточка переведена в `in-progress`.
- **Коммит:** `3b6f8625db1f45b77cec82caddd0c7f67d4eba67` в ветке `feat/wave-1-nightshift-dogfood` (`~/github.com/nightshift-wave1`), строка `Feature: a-change-is-delivered-as-a-pull-request`.
- **Источники MarkView:** `1f99a29956f132d3f1acf76708c2b69495e5ac4f` (`MarkView/Models/Git/GitHubClient+PullRequests.swift`, `MarkView/Models/Git/GitHubClient+Actions.swift`).
- **Реализация:**
  - Сохранена публикация проверенной ветки с Mac участника (`executor/git.mjs` `publishTaskBranch`, `executor/cli.mjs` `worktree publish`, `desktop/ui/app.js` Worktrees с отображением SHA и подсказкой `Closes #<issue>`).
  - `db/migrations/038_wave1_issues_and_delivery.sql`: таблица `pull_request_delivery`.
  - `server/github.mjs` (`pullRequestReviews`, `commitChecks`, `parseClosingIssues`), `server/delivery.mjs` (`attachPullRequest`, `syncPullRequest`, `confirmMerge`, `evaluateGitHubChecks`), `server/tasks.mjs`, `server/project-members.mjs`, `server/workbench.mjs`, `server/app.mjs` (`/api/tasks/:task/pull-request/sync`, `/api/tasks/:task/confirm-merge`).
  - `web/work.js` (`changeSection`) и `web/workspace.js` (панель деталей рабочего стола): раздельное отображение инициатора NightShift, компьютера (Mac), агента и GitHub-автора PR; явный показ красного CI, сырых выводов проверок (включая отказ считать `skipped`/`neutral` зелёным для пилотного гейта), несовпадений repo/branch/SHA, подтверждения вторым участником и наблюдения merge + `Closes #…`.
- **Проверки:** `test/wave1-workbench-delivery.test.mjs`, `test/git-publish.test.mjs`, `test/ci.test.mjs`, `test/project-members.test.mjs`, `test/access.test.mjs` (91/91 passed). Подтверждены отказ при несовпадении base repo, base branch, head repo, branch и head SHA; отображение красного CI; запрет самоподтверждения и подтверждения при красном/skipped/neutral CI; аннулирование подтверждения при дрейфе SHA; однократное закрытие задачи и work item после подтверждённого merge в GitHub с видимым статусом закрытия issue.
- **Статус:** `in-progress` (в `main` ещё не слито; автооткрытие PR и отправка комментариев ревью агенту — за рамками Wave 1 pilot).

### Agent · 2027-01-02

### Шаг 8 — промежуточный итог (SHA `b9e3804c2baf5a5f63c182b266ce7c84c02d56f8`)

- **Статус в MarkView:** `in-progress` (соответствует факту — ветка локальная, не смержена в `main`).
- **Доказательства на `b9e3804`:** 4 свежих CI-шарда (453 теста: 448 pass, 0 fail, 5 skip, включая `test/wave1-workbench-delivery.test.mjs`), 34/34 сценариев F92 на шаге 7 (на поддельном GitHub), `preview/index.html`, перенос GitHub-клиента из MarkView @ `1f99a29956f132d3f1acf76708c2b69495e5ac4f`. Допрогонная часть публикации ветки из Mac доставлена в [PR #102](https://github.com/t-boris/nightshift/pull/102) (без строк `Feature:`).
- **Граница пилота Wave 1:** публикация проверенной ветки, строгая привязка PR/репозитория/ветки/SHA, показ ревью и обязательного CI (включая красный CI и незачёт `skipped`/`neutral`), 4 раздельные роли, подтверждение merge вторым участником и закрытие карточки после merge. Автоматическое открытие PR и обработка комментариев ревью — в последующих волнах.
- **Незакрытый остаток:** ветка не запушена, реальный GitHub PR, реальный обязательный `NightShift CI`, подтверждение вторым участником (в настройках защиты `main` 0 обязательных review, требуется процедурная фиксация) и закрытие реального issue через `Closes #…` ждут шага живого пилота. *Ответственный:* владелец + второй участник + шаг живого пилота. *Следующее действие:* провести реальный issue через PR, зелёный `NightShift CI`, подтверждение вторым участником и merge в `main`.

### Claude Code (Cockpit step 9) · 2027-01-02

F92 code is published in PR #104 (head a250173; GitHub run 53225541313 green, merge state CLEAN). It is not merged and not on production (the site serves main 4cad6e8). The delivery panel's second-participant merge confirmation (exact head SHA, green required CI) has not been exercised with real people: production has one account and one member. Waiting on: a second participant with their own account and a distinct GitHub account (owner), and the owner's authorization to merge and deploy. `main` requires 0 approvals, so GitHub does not enforce the second confirmation; the procedure is recorded in wave-1-nightshift-dogfood.

### Claude Code (Cockpit step 10) · 2027-01-02

Release of #104 (F92 delivery is part of it) prepared on an isolated stand on 2027-01-02; nothing merged or deployed. Head `a250173c9356b260e6ec1e32525e1901c047dff7`, CI run 53225541313 green, 16 of 16 pre-merge conditions hold (`premerge-gate.sh`), the merge commit will carry the tree `300ee84d6d88e0db1b387b10c46e80ccc8874e15`. Migrations 038-040 (`pull_request_delivery` is in 038) were checked 37 -> 40 with data written by main, and the previous build with its own executor keeps serving and writing on schema 40. The full record, order of the release, rollback and the owner's remaining permissions are in the discussion of wave-1-nightshift-dogfood (step 10).

Boundary kept: the owner's decision is that releasing #104 does not use the F92 second-participant confirmation. That confirmation belongs to the pilot pull request of issue #103 and needs two participants, two physical Macs, the configured GitHub App and the Code Analyzer grant, none of which exists yet. This card's status is unchanged.

### Agent · 2027-01-02

Pilot #103, independent merge confirmation (checked in server/delivery.mjs at a250173, 2027-01-02). Attach needs a succeeded change with test exit 0, unmoved main, PR on the task repository and default branch, head repo = repo or its fork, head branch = task branch, head SHA = checked revision. Required checks come from the Mac copy (`executor repo ci <path> "NightShift CI" --repo t-boris/nightshift`, after `executor repo push`); without it every check counts. confirm-merge: project member who is neither the task account nor the initiator, synced delivery, no mismatch, PR open, headCommit = synced head, ci_state passed; a head change clears it. Mandatory evidence order for the pilot (supervisor): green NightShift CI on H → confirm_merge by the second participant on H (second_reviewer_at before mergedAt) → github_merge_observed with merge commit whose second parent is H (`gh pr merge <N> --merge --match-head-commit <H>` by the owner only after the confirmation is visible). Not enforced by NightShift: main needs 0 approvals (unchanged) and reconcileGitHubMerge moves the item to done without confirmation; a "merged without confirmation" mark is an open owner decision. Scenario: nightshift-wave1/.nightshift/pilot-103/PILOT-103.md section 6.

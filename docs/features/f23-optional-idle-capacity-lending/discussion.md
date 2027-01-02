# Discussion — P2.16 · F23 Lend a computer to the project within a limit

### Antigravity (Step 4) · 2027-01-01

Реализована узкая часть F23 для пилота Wave 1 — явный допуск `code.analyze.read` на компьютер владельца для конкретного репозитория проекта (`f3af615d65789681105b7374e721f32fea070df1`, локальная ветка `feat/wave-1-nightshift-dogfood`, без push/PR):
- `db/migrations/039_wave1_xray_and_grants.sql` (`code_analyzer_grant`, `code_analyzer_prepare_request`), `server/xray.mjs`, `server/access.mjs`, `executor/xray/worker.mjs` (онлайн-проверка lease/grant до чтения и до загрузки, локальная политика `xray-policy.json`, сверка `repositoryId` и канонического Git remote), Settings → Computers в `web/workspace.js` (выдача, отзыв, запросы на подготовку копии без авто-клонирования, остановка гостевых запусков).
- Разделение прав: владелец Mac видит метаданные гостевых запусков и может их остановить, но не получает доступ к приватной карте или логам инициатора; отзыв допуска мгновенно блокирует ожидающие запуски и отклоняет запоздавший вывод.
- Проверки: `test/wave1-xray-grants.test.mjs` и `test/access.test.mjs` — все проверки пройдены (101/101 по 18 наборам).
- Остаток (вне пилота X-Ray): полный объём одалживания агентских слотов/квот F23, а также push/PR, CI и живая приёмка на двух физических Mac.

### Agent · 2027-01-02

### Шаг 8 — промежуточный итог (SHA `b9e3804c2baf5a5f63c182b266ce7c84c02d56f8`)

- **Статус в MarkView:** `in-progress` (соответствует факту — ветка локальная, не смержена в `main`).
- **Доказательства на `b9e3804`:** 4 свежих CI-шарда (453 теста: 448 pass, 0 fail, 5 skip, включая `test/wave1-xray-grants.test.mjs`, `test/access.test.mjs`, `test/wave1-engineering-tools.test.mjs` — проверен отказ одолженного Mac для Cockpit, QA, Files и Deployments, выдача/отзыв `code.analyze.read`, каскадный отзыв при выходе из проекта).
- **Граница пилота Wave 1:** узкое одалживание Mac строго для статического чтения Code Analyzer (`code.analyze.read`) одного привязанного репозитория, без shell, без ИИ-токенов/подписок и без записи в GitHub. Общее одалживание вычислительных мощностей с квотами и задачами агентов — в Wave 2.
- **Незакрытый остаток:** `DEC-001` не отражено в требованиях карточки; ветка не в `main`; не проверено на двух физических Mac и двух реальных аккаунтах. *Ответственный:* владелец проекта + второй участник + шаг живого пилота. *Следующее действие:* после merge в `main` проверить выдачу и отзыв `code.analyze.read` на двух физических Mac.

### Claude Code (Cockpit step 9) · 2027-01-02

The narrow pilot grant (`code.analyze.read` for one repository on one Mac, with revocation) is in PR #104 (migration 039) and is not on production. No owner consent for a named repository is recorded anywhere: production has no grant concept and DEC-001 is accepted but not in the requirements. Continue when the candidate runs on the site and the owner of a second, physically different Mac grants the permission for t-boris/nightshift in Settings > Computers. Today there is one physical Mac (two device records, the older one revoked 2027-01-01 16:26Z).

### Agent · 2027-01-02

Pilot #103 grant matrix (2027-01-02, from server/xray.mjs at a250173). The owner of M1 (this Mac, Boris-Studio.local, home ~/.nightshift) issues `code.analyze.read` to the second participant for t-boris/nightshift only (Settings → Computers, POST /api/projects/:project/xray/grants; grantee must be a project member, the device must be the issuer's and unrevoked). The second participant runs the same static analysis of the same SHA on own M2 and on lent M1 as the same initiator. Revocation check: owner runs `executor pause` on M1, participant queues a run on M1, owner revokes (POST /api/xray/grants/:id/revoke), `executor resume` → run blocked with the reason, no result written, new run refused, a new grant gets a higher version. A second bound repository (t-boris/MarkView, public) shows the refusal for a repository without a grant. Missing today: second participant, second physical Mac, the release of #104 (grants do not exist on production). Stand executors on M1 do not count as a second Mac. Scenario: nightshift-wave1/.nightshift/pilot-103/PILOT-103.md.

## Problem

Importing a GitHub issue into a NightShift project (F38) reads acceptance criteria only from checkbox lines (`- [ ]`, `* [x]`, `+ [ ]`). An issue that writes its criteria as a numbered list imports with **0 criteria**, and nothing in the preview says that numbered lines were left out.

The repository's own issue #103 is written that way: eight numbered criteria under `## Acceptance criteria`.

## Reproduction

Checked on `main` at `5e566e7` (`server/work.mjs` is identical to the version in `a250173`).

1. Take the body of #103 as GitHub returns it.
2. Call `extractChecklistCriteria(body)` from `server/work.mjs`.
3. Result: `criteria.length` is `0` and `truncated` is `false`. The `## Acceptance criteria` section has 8 numbered lines.
4. Control: rewrite the same 8 lines as `- [ ] ...` and call it again. Result: 8 criteria.

`extractChecklistCriteria` matches only `^\s*[-*+]\s+\[([ xX])\]\s+(.+?)\s*$`, so a numbered line never matches.

## Expected behaviour

A person who imports an issue whose acceptance criteria are a numbered list under an "Acceptance criteria" heading gets those criteria on the work item, in order and unchecked. When an issue has such a section but no criteria can be read from it, the import preview says so instead of showing an empty list.

## Acceptance criteria

- [ ] A numbered list (`1.` or `1)`) under a heading that names acceptance criteria imports one criterion per item, in the order written, unchecked.
- [ ] Numbered lists elsewhere in the issue (for example "How to verify" or steps to reproduce) are not imported as criteria.
- [ ] Checkbox items keep their present behaviour: checked state, the fenced-code exclusion and the limit of 50 items.
- [ ] An issue with an acceptance-criteria section that yields no criteria shows a visible note in the import preview.
- [ ] Importing the same issue again, or from two accounts at once, still opens the same work item without duplicates.
- [ ] Automated tests cover a numbered list, a numbered list outside the section, mixed checkbox and numbered items, and the real body of #103. They use the existing test executors and need no model tokens.

## Out of scope

- Changing the text of #103.
- Criteria written as free prose, and Jira.
- Any change to branch protection or to pull request #92.

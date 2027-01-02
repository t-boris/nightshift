## Problem

The packaged NightShift Mac app cannot say which Git revision it was built from.

- The version in `desktop/src-tauri/tauri.conf.json` and `desktop/src-tauri/Cargo.toml` is the fixed `0.1.0`. Nothing in the app window or the menu bar shows a revision.
- `executor version` reads the revision from a Git checkout. A copy bundled inside the `.app` has no `.git`, so it prints `not a Git checkout` and cannot compare itself with the site's `/api/version`.
- The only link between a built package and a commit today is the separate `provenance.json` of a release rehearsal, which the person using the app never sees.

So nobody can confirm from the app itself that the Mac app and the site run the same revision. The NightShift Wave 1 pilot (card `wave-1-nightshift-dogfood`, criterion "the site and the Mac app are checked on the final revision") needs exactly that check.

## Expected behaviour

A person opening the packaged Mac app can read the full Git commit it was built from, and the bundled CLI reports the same value and compares it with the site.

## Acceptance criteria

1. The app window shows the 40-character commit the package was built from, with a short form for reading and the full value available to copy. The same short form appears in the menu bar menu.
2. `executor version` and `executor version --json`, run from the copy inside the `.app`, report that commit instead of `not a Git checkout`, and say whether it is the same as the site's `/api/version` commit.
3. The value is written into the package at build time from the source tree. It is not read from Git or from the user's environment when the app runs.
4. A package built from a tree with uncommitted changes says so (for example `dirty`) and never presents itself as a clean commit.
5. Two builds of the same clean commit show the same value. Builds of two different commits show different values.
6. The release check (`scripts/release.mjs verify` or the provenance check) fails when the value inside the package differs from the commit being released.
7. Automated tests cover the build-time value, the CLI output for a copy without `.git`, and the dirty marker. They use the existing test executors and need no model tokens.
8. The revision fits in the narrowest supported app window (820 px wide) without clipping or moving other controls, with a screenshot of the window attached to the pull request.

## Out of scope

- Changing the app's `0.1.0` product version or the update mechanism.
- Code signing and notarization.
- Showing the revision of the site inside the app beyond the comparison in `executor version`.

## How to verify

Build the package from a clean commit, open the app and run `executor version --json` from inside the bundle. Both must show that commit. Build again with one uncommitted change and check the dirty marker.

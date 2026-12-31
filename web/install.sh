#!/bin/sh
# NightShift installer. Read it before you run it: it is short, and the site shows the same text at /install.sh.
#
# What it does, in order:
#   1. checks that git and Node.js 22 or newer are installed (it installs nothing itself);
#   2. asks the site which commit it runs;
#   3. downloads the NightShift code into ~/.nightshift/app and moves it to exactly that commit,
#      then checks that Git ended on that hash (the hash covers every file; nothing else is downloaded);
#   4. writes one small launcher, ~/.nightshift/bin/nightshift;
#   5. with --code, pairs this computer with the site, and with --service starts it at login;
#   6. on Linux, says whether bubblewrap is installed: NightShift runs your tests only inside it.
#
# What it does not do: it does not use sudo, edit your shell profile, or start anything unless you pass --service.
#
#   curl -fsSL <site>/install.sh | sh -s -- --site <site> --code <one-time code> [--name <name>] [--service]
#
# The whole script is one function that runs on the last line, so a download that stops half way does nothing.

main() {
  set -eu

  site=""; code=""; name=""; service=0
  home="${NIGHTSHIFT_HOME:-$HOME/.nightshift}"
  repo="${NIGHTSHIFT_REPO:-https://github.com/t-boris/nightshift.git}"

  while [ $# -gt 0 ]; do
    case "$1" in
      --site) site="${2:-}"; shift 2 ;;
      --code) code="${2:-}"; shift 2 ;;
      --name) name="${2:-}"; shift 2 ;;
      --service) service=1; shift ;;
      --help|-h) sed -n '2,18p' "$0" 2>/dev/null || echo "See https://github.com/t-boris/nightshift"; return 0 ;;
      *) echo "Unknown option: $1" >&2; return 2 ;;
    esac
  done

  fail() { echo "NightShift installer: $*" >&2; exit 1; }
  say() { echo "==> $*"; }

  [ -n "$site" ] || fail "Say which site this computer belongs to: --site https://your-site"
  case "$site" in
    https://*|http://127.0.0.1*|http://localhost*) ;;
    *) fail "The site must be an https address (or localhost): $site" ;;
  esac
  site="${site%/}"

  command -v git >/dev/null 2>&1 || fail "git is not installed. Install it (for example: xcode-select --install, or your package manager) and run this again."
  command -v node >/dev/null 2>&1 || fail "Node.js is not installed. Install version 22 or newer from https://nodejs.org and run this again."
  major="$(node -p 'process.versions.node.split(".")[0]')"
  [ "$major" -ge 22 ] || fail "Node.js $major is too old: NightShift needs 22 or newer. Update it and run this again."
  command -v curl >/dev/null 2>&1 || fail "curl is not installed."

  say "Asking $site which version it runs"
  answer="$(curl -fsS --max-time 20 "$site/api/version")" || fail "The site did not answer at $site/api/version"
  commit="$(printf '%s' "$answer" | sed -n 's/.*"commit"[[:space:]]*:[[:space:]]*"\([0-9a-f]\{40\}\)".*/\1/p')"
  [ -n "$commit" ] || fail "The site does not say which commit it runs, so nothing was installed. Use the manual steps in the NightShift documentation."

  app="$home/app"
  mkdir -p "$home"
  chmod 700 "$home"
  if [ -d "$app/.git" ]; then
    [ -z "$(git -C "$app" status --porcelain)" ] || fail "$app has changes of its own. Commit or discard them, then run this again."
    say "Updating the copy in $app"
  else
    [ ! -e "$app" ] || fail "$app exists and is not a NightShift checkout. Move it away and run this again."
    say "Downloading NightShift into $app"
    git clone --quiet --no-checkout "$repo" "$app" || fail "Could not download $repo"
  fi
  git -C "$app" fetch --quiet origin "$commit" 2>/dev/null || git -C "$app" fetch --quiet origin || fail "Could not fetch from $repo"
  git -C "$app" cat-file -e "$commit^{commit}" 2>/dev/null || fail "The repository does not have the commit $commit that the site runs."
  git -C "$app" checkout --quiet --detach "$commit" || fail "Could not check out $commit"
  [ "$(git -C "$app" rev-parse HEAD)" = "$commit" ] || fail "Git did not end on the commit the site runs. Nothing was set up."
  say "Code is at $(printf '%s' "$commit" | cut -c1-7), the version the site runs"

  mkdir -p "$home/bin"
  launcher="$home/bin/nightshift"
  nodepath="$(command -v node)"
  {
    echo '#!/bin/sh'
    echo "NIGHTSHIFT_HOME='$home'"
    echo 'export NIGHTSHIFT_HOME'
    echo "exec '$nodepath' '$app/executor/cli.mjs' \"\$@\""
  } > "$launcher"
  chmod 755 "$launcher"

  if [ -n "$code" ]; then
    say "Pairing this computer with $site"
    if [ -n "$name" ]; then
      "$launcher" pair "$site" "$code" --name "$name" || fail "Pairing failed. The code works once and for a few minutes: make a new one on the site."
    else
      "$launcher" pair "$site" "$code" || fail "Pairing failed. The code works once and for a few minutes: make a new one on the site."
    fi
  fi

  if [ "$service" = 1 ]; then
    [ -n "$code" ] || [ -f "$home/pairing.json" ] || fail "Pair this computer first (--code), then start it at login."
    say "Starting NightShift at login"
    "$launcher" service install || fail "Could not set up starting at login."
  fi

  echo
  # The sandbox of the owner's tests on Linux is a program of the system. This script only says so: it installs nothing.
  if [ "$(uname -s)" = Linux ] && ! command -v "${NIGHTSHIFT_BWRAP_BIN:-bwrap}" >/dev/null 2>&1; then
    echo "Note: bubblewrap is not installed. NightShift runs the test of a task only inside it, and refuses to run a test without it."
    echo "Install it (for example: sudo apt install bubblewrap) before the first task. This script installs nothing itself."
    echo
  fi
  echo "Done. The command is $launcher"
  case ":$PATH:" in *":$home/bin:"*) ;; *) echo "To type just 'nightshift', add $home/bin to your PATH (this script does not edit your profile)." ;; esac
  if [ "$service" = 1 ]; then
    echo "NightShift starts at login and now. Log: $home/executor.log"
  elif [ -n "$code" ]; then
    echo "Start it with: $launcher start"
  else
    echo "Pair it with: $launcher pair $site <code from the site>"
  fi
}

main "$@"

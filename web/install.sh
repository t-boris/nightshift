#!/bin/sh
# NightShift installer. Read it before you run it: it is short, and the site shows the same text at /install.sh.
#
# What it does, in order:
#   1. checks Git and Node.js 22 or newer, and offers to install missing tools with Homebrew when available;
#   2. asks the site which commit it runs;
#   3. downloads the NightShift code into ~/.nightshift/app and moves it to exactly that commit,
#      then checks that Git ended on that hash (the hash covers every file; nothing else is downloaded);
#   4. writes one small launcher, ~/.nightshift/bin/nightshift;
#   5. keeps a pairing with this site, or pairs a new computer with --code. --service starts it at login;
#   6. on Linux, says whether bubblewrap is installed: NightShift runs your tests only inside it.
#
# It does not edit your shell profile. With permission it can install prerequisites, and it can restart an idle installed service after an update.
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
  check_dependencies() {
    git_needed=0; node_needed=0
    command -v git >/dev/null 2>&1 || git_needed=1
    major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || true)"
    case "$major" in ''|*[!0-9]*) node_needed=1 ;; *) [ "$major" -ge 22 ] || node_needed=1 ;; esac
  }

  dependency_help() {
    if [ "$git_needed" = 1 ]; then
      if [ "$system" = Darwin ]; then
        echo "Install Git: run xcode-select --install and complete the installer."
      elif command -v apt-get >/dev/null 2>&1; then
        echo "Install Git: sudo apt-get update && sudo apt-get install git"
      elif command -v dnf >/dev/null 2>&1; then
        echo "Install Git: sudo dnf install git"
      elif command -v apk >/dev/null 2>&1; then
        echo "Install Git as root: apk add git"
      else
        echo "Install Git using the instructions for your system at https://git-scm.com/install."
      fi
    fi
    if [ "$node_needed" = 1 ]; then
      if command -v brew >/dev/null 2>&1; then
        echo 'Install Node.js 22: brew install node@22'
        echo 'Then run: export PATH="$(brew --prefix node@22)/bin:$PATH"'
      else
        echo "At https://nodejs.org/en/download choose Node.js 22 LTS or later, your OS and architecture."
        if [ "$system" = Darwin ]; then
          echo "Open the macOS installer package, then open a new terminal and run node --version."
        else
          echo 'For a standalone Linux binary, set archive to the downloaded tar file, then run:'
          echo '  mkdir -p "$HOME/.local/opt/node"'
          echo '  tar -xf "$archive" -C "$HOME/.local/opt/node" --strip-components=1'
          echo '  export PATH="$HOME/.local/opt/node/bin:$PATH"'
          echo '  node --version'
        fi
      fi
    fi
  }

  system="$(uname -s)"
  check_dependencies
  if [ "$git_needed" = 1 ] || [ "$node_needed" = 1 ]; then
    if command -v brew >/dev/null 2>&1 && { [ -t 1 ] || [ -t 2 ]; }; then
      set --
      [ "$git_needed" = 0 ] || set -- "$@" git
      [ "$node_needed" = 0 ] || set -- "$@" node@22
      printf 'Install these required tools via Homebrew: %s? [y/N] ' "$*" >&2
      if IFS= read -r answer 2>/dev/null </dev/tty; then
        case "$answer" in
          y|Y|yes|YES)
            if brew install "$@"; then
              if [ "$node_needed" = 1 ]; then
                node_prefix="$(brew --prefix node@22)"
                PATH="$node_prefix/bin:$PATH"
                export PATH
              fi
              check_dependencies
            fi
            ;;
        esac
      fi
    fi
    if [ "$git_needed" = 1 ] || [ "$node_needed" = 1 ]; then
      dependency_help >&2
      fail "Install the required tools, then run the NightShift line again."
    fi
  fi
  command -v curl >/dev/null 2>&1 || fail "curl is not installed."

  site="$(node -e '
    const url = new URL(process.argv[1])
    if (url.username || url.password) process.exit(1)
    if (url.protocol !== "https:" && (url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) process.exit(1)
    console.log(url.origin)
  ' "$site" 2>/dev/null)" || fail "The site must be an HTTPS address (or localhost)."

  paired=0
  if [ -f "$home/pairing.json" ]; then
    state="$(node -e '
      const { site, revoked } = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"))
      console.log(site !== process.argv[2] ? "different" : revoked ? "revoked" : "paired")
    ' "$home/pairing.json" "$site" 2>/dev/null)" || fail "Cannot read the existing pairing. Nothing was changed."
    case "$state" in
      different) fail "This computer is paired with a different site. Nothing was changed." ;;
      paired) paired=1 ;;
    esac
  fi

  say "Asking $site which version it runs"
  answer="$(curl -fsS --max-time 20 "$site/api/version")" || fail "The site did not answer at $site/api/version"
  commit="$(printf '%s' "$answer" | sed -n 's/.*"commit"[[:space:]]*:[[:space:]]*"\([0-9a-f]\{40\}\)".*/\1/p')"
  [ -n "$commit" ] || fail "The site does not say which commit it runs, so nothing was installed. Use the manual steps in the NightShift documentation."

  app="$home/app"
  previous=""
  mkdir -p "$home"
  chmod 700 "$home"
  if [ -d "$app/.git" ]; then
    [ -z "$(git -C "$app" status --porcelain)" ] || fail "$app has changes of its own. Commit or discard them, then run this again."
    previous="$(git -C "$app" rev-parse HEAD 2>/dev/null || true)"
    say "Updating the copy in $app"
  else
    [ ! -e "$app" ] || fail "$app exists and is not a NightShift checkout. Move it away and run this again."
    say "Downloading NightShift into $app"
    git clone --quiet --no-checkout -- "$repo" "$app" || fail "Could not download $repo"
  fi
  git -C "$app" fetch --quiet origin "$commit" 2>/dev/null || git -C "$app" fetch --quiet origin || fail "Could not fetch from $repo"
  git -C "$app" cat-file -e "$commit^{commit}" 2>/dev/null || fail "The repository does not have the commit $commit that the site runs."
  git -C "$app" checkout --quiet --detach "$commit" || fail "Could not check out $commit"
  [ "$(git -C "$app" rev-parse HEAD)" = "$commit" ] || fail "Git did not end on the commit the site runs. Nothing was set up."
  say "Code is at $(printf '%s' "$commit" | cut -c1-7), the version the site runs"

  mkdir -p "$home/bin"
  launcher="$home/bin/nightshift"
  nodepath="$(command -v node)"
  temporary_launcher="$(mktemp "$home/bin/.nightshift-XXXXXX")"
  node -e '
    const [target, home, node, cli] = process.argv.slice(1)
    const singleQuote = String.fromCharCode(39)
    const shellQuote = value => singleQuote + value.split(singleQuote).join(singleQuote + "\\" + singleQuote + singleQuote) + singleQuote
    const launcher = "#!/bin/sh\nexport NIGHTSHIFT_HOME=" + shellQuote(home) +
      "\nexec " + shellQuote(node) + " " + shellQuote(cli) + " \"$@\"\n"
    require("node:fs").writeFileSync(target, launcher)
  ' "$temporary_launcher" "$home" "$nodepath" "$app/executor/cli.mjs"
  chmod 755 "$temporary_launcher"
  mv -f "$temporary_launcher" "$launcher"

  if [ "$paired" = 1 ]; then
    say "Kept the existing pairing with $site"
  elif [ -n "$code" ]; then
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
    if [ "$paired" = 1 ]; then
      "$launcher" service install --if-missing || fail "Could not set up starting at login."
    else
      "$launcher" service install || fail "Could not set up starting at login."
    fi
  fi

  echo
  # The sandbox of the owner's tests on Linux is a program of the system. This script only says so: it installs nothing.
  if [ "$system" = Linux ] && ! command -v "${NIGHTSHIFT_BWRAP_BIN:-bwrap}" >/dev/null 2>&1; then
    echo "Note: bubblewrap is not installed. NightShift runs the test of a task only inside it, and refuses to run a test without it."
    echo "Install it (for example: sudo apt install bubblewrap) before the first task. This script installs nothing itself."
    echo
  fi
  if [ "$paired" = 1 ] && [ -n "$previous" ] && [ "$previous" != "$commit" ]; then
    "$launcher" service restart --if-installed || fail "The copy was updated. Run service restart to restart it."
  fi
  echo "Done. The command is $launcher"
  case ":$PATH:" in *":$home/bin:"*) ;; *) echo "To type just 'nightshift', add $home/bin to your PATH (this script does not edit your profile)." ;; esac
  if [ "$service" = 1 ]; then
    echo "NightShift starts at login and now. Log: $home/executor.log"
  elif [ "$paired" = 1 ] || [ -n "$code" ]; then
    echo "Start it with: $launcher start"
  else
    echo "Pair it with: $launcher pair $site <code from the site>"
  fi
}

main "$@"

# Setting up another computer

The site has an **Add a computer** button on the Computers page. It makes a one-time code (valid for a few minutes, usable once) and shows one line to run in a terminal on the new computer:

```sh
curl -fsSL https://<your site>/install.sh | sh -s -- --site https://<your site> --code <code> [--service]
```

The site never runs anything on a computer. The line is yours to run, and [`web/install.sh`](../web/install.sh) is the text it downloads (the page links to it so it can be read first).

## What the script does

1. Checks that `git`, `curl` and Node.js 22 or newer are installed. It installs nothing itself and uses no `sudo`.
2. Asks the site which Git commit it runs (`/api/version`). A site released without that says so, and nothing is installed.
3. Clones the repository into `~/.nightshift/app`, moves it to exactly that commit and checks that Git ended on that hash. The hash covers every file, so no other download is checked. The executor uses only Node's own modules, so nothing else is fetched.
4. Writes one launcher, `~/.nightshift/bin/nightshift`. Your shell profile is not edited: add `~/.nightshift/bin` to `PATH` yourself if you want to type `nightshift`.
5. With `--code`, pairs the computer. With `--service`, starts the executor at login.
6. On Linux, says whether bubblewrap is installed. NightShift runs the test of a task only inside it, and installs nothing itself: install it with your package manager (`sudo apt install bubblewrap`, `sudo dnf install bubblewrap`). Without it a task's test is refused, not run.

The whole script is one function that runs on its last line, so a download that stops half way does nothing. Run it again at any time: a folder with changes of its own is refused.

## After the installation

| Command | What it does |
| --- | --- |
| `nightshift version` | The commit here and the commit the site runs |
| `nightshift update` | Moves the installer's copy to the commit the site runs. It refuses a copy with changes of its own, and it never moves a developer's own checkout. The site never updates a computer by itself |
| `nightshift service install` | macOS: a LaunchAgent (`~/Library/LaunchAgents/ai.nightshift.executor.plist`). Linux: a user unit (`~/.config/systemd/user/nightshift-executor.service`) |
| `nightshift service install --dry-run` | Shows the file and the commands without writing or running anything |
| `nightshift service uninstall`, `status`, `restart` | The rest of the service |

The service takes the `PATH` of the terminal that installs it (without repeats or missing folders), so the agents installed there are found. When the menu app already runs the executor, the service waits: only one executor runs per computer. On Linux a user service runs only while you are logged in unless lingering is on. `service install` turns it on for you when the system allows that without `sudo`, and `service uninstall` turns it off again only if the installer was the one that turned it on. When the system refuses, the command prints the exact line to run once: `sudo loginctl enable-linger <user>`. `service status` says whether the executor starts at boot.

Computers shows the operating system of each computer. On Linux it marks call capture, noticing calls and dictation as unavailable (they need macOS programs), and shows the sandbox of the tests: bubblewrap, or a warning with what to install.

The computer's page on the site shows which commit it runs, whether that is the site's, and the commands above. A computer can be renamed there.

## For the person who releases

Give the deployment the full commit as well as the short revision, or the site cannot offer an installation:

```sh
vercel deploy --prod --env NIGHTSHIFT_REVISION="$(git rev-parse --short HEAD)" --env NIGHTSHIFT_COMMIT="$(git rev-parse HEAD)"
```

For a repository that is not public, or a fork, set `NIGHTSHIFT_REPO` when running the script.

Not covered here: the signed macOS menu app, which needs Rust and a signing identity (see the roadmap).

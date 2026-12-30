---
name: computer-check
description: Check that this computer has what NightShift needs (Node 22 or later, Git with a user name and email, signed-in coding agents), report free disk and memory, and offer to fix what is missing. Use when asked whether this computer is ready, healthy or set up.
---

# Computer check

Check, then report. Change nothing unless the owner agrees to it.

Run the checks one plain command at a time, so that each can be read at a glance:

1. `node --version` — NightShift needs Node 22 or later.
2. `git --version`, then `git config --global user.name` and `git config --global user.email` — work is committed under that name.
3. `codex --version` and `claude --version` — which coding agents are installed. For each one found, say whether it
   looks signed in (a failed version check or a login message means it does not).
4. Disk: `df -h /` — report what is free. Under 10 GB free deserves a warning.
5. Memory: on macOS `vm_stat` (pages free plus inactive, 16 KiB each on Apple silicon); on Linux `free -h`.

Report in plain words, one line per item: what you found and whether it is fine. Put the problems first.

For each problem, say what would fix it and how long it takes (for example `brew install node@22`), and ask the owner
before running it. Never print or copy passwords, tokens or keys, and do not read NightShift's credential files.

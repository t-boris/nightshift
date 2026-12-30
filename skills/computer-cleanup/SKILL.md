---
name: computer-cleanup
description: Find what takes the most disk space on this computer (caches, build output, old downloads, containers) and propose what is safe to remove. Use when the disk is filling up. Never removes anything without the owner's agreement.
---

# Computer cleanup

Look first, propose second, delete only what the owner agrees to.

1. Start with `df -h /` to see how much is free.
2. Measure the usual suspects with `du -sh`, one place per command, skipping any that do not exist: `~/Library/Caches`,
   `~/.cache`, `~/.npm`, `~/Library/Developer/Xcode/DerivedData`, `~/Downloads`, `~/.Trash`.
3. If Docker is installed, `docker system df` shows what its images and volumes take.
4. Look for dependency folders that can be rebuilt: `find ~ -maxdepth 4 -name node_modules -type d -prune`, and say
   how big the largest few are.

Report a short list: place, size, and whether it is safe to remove and why (a cache rebuilds itself; a download is the
owner's own file and is theirs to judge). Biggest first, at most ten lines.

When the owner agrees to a specific item, remove exactly that item with the standard tool for it (`npm cache clean --force`,
`docker system prune` without `--volumes`, moving a folder to the Trash) and report how much was freed. Never use `rm -rf`
on a path you were not asked to remove, never touch repositories or anything under `~/.nightshift`, and never remove
Docker volumes without asking about each one.

# Jira cards for Herdr

Jira cards is a Herdr mod. It shows one card per Jira ticket you work on, with a row of bricks for each delivery step. Herdr is the terminal app that runs many Claude Code sessions side by side.

## Install

You need the Herdr app first. Then:

1. Clone the repo:

   ```sh
   git clone https://github.com/sznajderm/herdr-task-manager.git ~/code/herdr-task-manager
   ```

2. Run the installer:

   ```sh
   ~/code/herdr-task-manager/install.sh
   ```

   It links the `jira-cards` mod, the `tasks` layout and the `dracula` theme into `~/.config/herdr-app`. If you already had a file with the same name, the installer moves it to `~/.config/herdr-app/backup-<timestamp>/`. At the end, it lists any tools you are missing.

3. Restart Herdr. Press Cmd+Alt+L and pick the `tasks` layout.

4. Optional: to show or hide the panel with a key, add this line to the `global` section of `~/.config/herdr-app/keys.json`:

   ```json
   "cmd-shift-j": "layout.toggle:jira-panel"
   ```

To update later, run `git pull` and restart Herdr.

## Tools it uses

| Tool | Used for | Without it |
| --- | --- | --- |
| `acli` (Atlassian CLI), logged in | The tickets | No cards |
| `gh` (GitHub CLI), logged in | The pull requests | No PR steps |
| `jq`, in your Claude Code status line | The Claude usage limits | No usage strip |

## Settings

Two environment variables tell Jira cards where to look. Both are optional. Set them in your shell profile, such as `~/.zshrc`, then restart Herdr.

| Variable | What it does | When it is not set |
| --- | --- | --- |
| `JIRA_CARDS_GH_ORG` | The GitHub org or user to read your pull requests from | Reads your pull requests from every repo |
| `JIRA_CARDS_REPOS` | Folders that hold your cloned repos, split by `:`. Each folder in them is read as a repo | Reads no local plans or branches |

```sh
export JIRA_CARDS_GH_ORG=acme
export JIRA_CARDS_REPOS="$HOME/Code/acme:$HOME/Projects"
```

The Jira site comes from `acli jira auth status`.

## Claude usage

A strip above the cards shows your Claude usage limits: the 5-hour window and the weekly window, each with the percent used and the time to reset. Claude Code gives these numbers only to its status line, so the status line saves them to `~/.cache/claude-usage.json`. The panel reads that file every minute.

To set it up, add this line to your status line script, after the line that reads the JSON from stdin:

```sh
echo "$input" | ~/code/herdr-task-manager/scripts/save-claude-usage.sh
```

The script needs `jq` and prints nothing. The numbers update each time a Claude Code session redraws its status line. Hover a meter to see when they were saved.

## What it shows

Jira cards shows one card per Jira ticket assigned to you now or before, updated in the last 30 days and not done. Tickets you reported and then handed on are left out. A sub-task's card sits inside its parent's card. The `tasks` layout keeps it on the right side of the window. In other layouts, open it as a popup from the palette (Cmd+Shift+P, "Jira cards").

Each card has a row of bricks, one per step: planned (shaped), implementation started, PR created, PR approved, deployed to staging, tested on staging by Claude, PR merged, and slideshow attached to Jira. Green is done, red is failed and grey is not yet. Hover a brick to see why. The chips above the cards filter by Jira status. You can pick more than one status. "Assigned to me" keeps only the tickets assigned to you now, which also show a green "Me" tag. All clears the filter.

| Step | Done when |
| --- | --- |
| Planned (shaped) | The ticket has the `shaped` label, or a repo has `.ai/plans/<KEY>*.md` |
| Implementation started | A PR exists, or a local branch `<KEY>...` has commits |
| PR created | A PR names the key in its branch or title |
| PR approved | Every PR is approved or merged |
| Deployed to staging | Every PR has the `staging` label |
| Tested on staging by Claude | Every PR has the `tested-automatically` label |
| PR merged | Every PR is merged |
| Slideshow attached | The ticket has an attachment with "slideshow" in its name |

"Every PR" leaves out PRs closed without merging. The card links every PR, and the ticket key links to Jira.

The first load takes about a minute. After that it opens at once with the last answer and refreshes in the background.

## Change the mod

The mod is in `mods/jira-cards/`. Herdr runs `main.js` and reads `mod.json`. Herdr writes `gpui-kit.d.ts` and `jsconfig.json` into the mod folder. Git ignores them.

## Check your changes

Run the checks before you push:

```sh
./scripts/check.sh
```

GitHub Actions runs the same script on every pull request and on each push to `main`. The script needs `git`, `python3`, `node` and `shellcheck`. It checks that:

- the shell scripts pass ShellCheck
- the Python, JavaScript and JSON files parse
- the tests pass: `tests/` covers `install.sh`, and `mods/jira-cards/stages.test.mjs` covers the steps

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
| `JIRA_CARDS_REPOS` | Folders that hold your cloned repos, split by `:`. Each folder in them is read as a repo | Reads no local plans |

```sh
export JIRA_CARDS_GH_ORG=acme
export JIRA_CARDS_REPOS="$HOME/Code/acme:$HOME/Projects"
```

The Jira site comes from `acli jira auth status`.

## Claude usage

A strip above the cards shows your Claude usage limits: the 5-hour window and the weekly window, each with the percent used and the time to reset. Claude Code gives these numbers only to its status line, so the status line saves them to `~/.cache/claude-usage.json`. The panel reads that file every minute.

If you use more than one Claude account, the strip shows one line per account, named by its email. The script reads the email from `.claude.json` in `CLAUDE_CONFIG_DIR` (or `~/.claude.json`) and saves to `~/.cache/claude-usage-<email>.json`. Two config dirs that log in to the same account share one file and one line. Use the same status line script in each config dir.

To set it up, add this line to your status line script, after the line that reads the JSON from stdin:

```sh
echo "$input" | ~/code/herdr-task-manager/scripts/save-claude-usage.sh
```

The script needs `jq` and prints nothing. The numbers update each time a Claude Code session redraws its status line. Hover a meter to see when they were saved.

## What it shows

Jira cards shows one card per Jira ticket assigned to you now or before, updated in the last 30 days and not done. Tickets you reported and then handed on are left out. A sub-task's card sits inside its parent's card. The `tasks` layout keeps it on the right side of the window. In other layouts, open it as a popup from the palette (Cmd+Shift+P, "Jira cards").

Each card has a row of bricks, one per step: planned (shaped), PR created, PR approved, deployed to dev or staging, tested on staging by Claude, slideshow attached to Jira, and PR merged. Green is done, red is failed and grey is not yet. Hover a brick to see why. The chips above the cards filter by Jira status. You can pick more than one status. "Assigned to me" keeps only the tickets assigned to you now, which also show a green "Me" tag. All clears the filter.

| Step | Done when |
| --- | --- |
| Planned (shaped) | The ticket has the `shaped` label, or a repo has `.ai/plans/<KEY>*.md` |
| PR created | A PR names the key in its branch or title |
| PR approved | Every PR is approved or merged |
| Deployed to dev or staging | Every PR has the `dev` or the `staging` label |
| Tested on staging by Claude | Every PR has the `tested-automatically` label |
| Slideshow attached | The ticket has an attachment with "slideshow" in its name |
| PR merged | Every PR is merged |

"Every PR" leaves out PRs closed without merging. The card links every PR, and the ticket key links to Jira.

Each card can hold a note of your own. Click "+ note" under the card and type. Click outside the note to close it. Click the note to edit it again. Notes stay on this Mac, in the mod's local storage. They are not sent to Jira.

The first load takes about a minute. After that it opens at once with the last answer and refreshes in the background.

## Session agents

The `tasks` layout uses `session-agents` for the Agents list on the left. It is a copy of Herdr's own `agents` mod with three features from SessionBar. They apply to Claude Code agents on this computer:

- **Background status.** A yellow dot and a "Background" section show a session whose turn ended while a background shell or subagent still runs. Herdr shows these as working.
- **Summary.** A second line under the agent says what the session is doing now, in one sentence. Claude Haiku writes it from the end of the transcript, at most once a minute per session.
- **Name.** A name you gave the session with `/rename` replaces Herdr's label.

Every 5 seconds the mod reads the session's process ID from `hc`, then reads `~/.claude/sessions/<pid>.json` and the end of the transcript. The summaries need the `claude` CLI on your `PATH`. Without it, the mod shows the last transcript line.

> **Privacy:** The summaries send short transcript excerpts to Claude through your own `claude` login.

The copy does not get Herdr's updates to its `agents` mod. `mods/session-agents/mod.json` records the version it came from. To take a newer version, run `herdr-app do mod.clone '{"name":"agents","as":"agents-new"}'` and merge the changes into `main.js` by hand.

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

# message-writer

A lightweight CLI that inspects your git diff and asks Codex to draft the commit message. It uses a tiny TypeScript shim plus `tsx`, so startup is instant and there is no build step.

## Setup

1. Install Node.js 18+.
2. Install dependencies at the repo root:
   ```bash
   npm install
   ```
3. Export your OpenAI key (Codex access required):
   ```bash
   export OPENAI_API_KEY=<your key>
   ```

## Usage

Stage changes and run the wrapper:

```bash
./message-writer
```

It shells into `tsx bin/message-writer.ts`, prints the suggested message, and exits. Pipe it straight into git if you want:

```bash
git commit -m "$(./message-writer)"
```

Common flags:

- `--include-unstaged` – include unstaged changes for extra context.
- `--context-lines <n>` – adjust unified diff context (default `3`).
- `--instructions "text"` – add guidance (e.g., "use Conventional Commits").
- `--print-prompt` – show the full prompt for debugging.
- `--model <name>` / `--temperature <0-1>` – tweak Codex parameters.

## Help

Run `./message-writer help` (or `-h`/`--help`) anytime to see the full flag list and defaults.

## Git integration ideas

- **Global binary** – copy or symlink `message-writer` somewhere on your `PATH` so `message-writer` works from any repo.
- **Alias** – `git config --global alias.message '!message-writer --include-unstaged'` lets you run `git message` for a preview.
- **Commit helper** – wrap git’s commit command:
  ```bash
  gcm() {
    local msg
    msg="$(message-writer "$@")" || return 1
    git commit -m "$msg"
  }
  ```
- **prepare-commit-msg hook** – create `.git/hooks/prepare-commit-msg` with:
  ```bash
  #!/usr/bin/env bash
  message-writer --include-unstaged > "$1"
  ```
  (Remember to `chmod +x` the hook.)

Because the script trims the diff to ~12k characters, requests stay fast even on big repos.

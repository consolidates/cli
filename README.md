# Consolidate CLI (`@consolidate/cli`)

Terminal-native CLI for Consolidate — designed for **developers**, **power users**, and **AI agents**.

## Quick Start

```bash
# Run from the monorepo
bun run cli

# Compile a standalone native binary
bun run cli:build
./packages/cli/dist/consolidate --help
```

## Authentication

```bash
# Interactive login (masked key input + live verification)
consolidate login

# Non-interactive login (CI / agents)
consolidate login --api-key sk_live_... --profile prod

# Or via environment variables
export CONSOLIDATE_API_KEY=sk_live_...
export CONSOLIDATE_API_URL=https://consolidate.sh

# Verify active profile & connectivity
consolidate whoami
```

## Interactive Mode (Terminal-Native)

Running `consolidate` in a TTY launches an inline interactive session in your normal terminal buffer (native scrollback, copy/paste, and search preserved):

- Type `/` for slash commands (`/orders`, `/customers`, `/events`, `/webhooks`, `/api`, `/profile`, `/help`, `/clear`, `/exit`)
- Press `Tab` for inline command and action autocomplete
- Use `↑` / `↓` for command history (persisted in `~/.config/consolidate/history`)

## Common Commands

```bash
# Resource commands
consolidate orders list --status confirmed --limit 20
consolidate orders get 1042
consolidate customers create --first-name Maya --email maya@studio.co
consolidate products list --all --jsonl
consolidate inventory levels --location-id <uuid>

# Raw API escape hatch (any /api/v1 endpoint)
consolidate api GET /orders?limit=5
consolidate api POST /customers -f first_name=Maya -f email=maya@studio.co

# Live domain event stream
consolidate events listen --type order.paid,customer.created

# Local webhook forwarding with HMAC-SHA256 signatures
consolidate webhooks listen --forward-to http://localhost:3000/webhooks

# Shell completions
consolidate completion zsh > ~/.zsh/completions/_consolidate
```

## AI Agent Ergonomics

- **Auto-JSON when piped**: Outputs pretty JSON automatically when stdout is not a TTY; force with `--json`, `--jsonl`, or `-q` (IDs only).
- **Zero hanging**: Never blocks on interactive prompts when stdin is not a TTY or `--no-input` / `--yes` is set.
- **Self-discovery**: `consolidate schema` (or `consolidate --help --json`) emits the full machine-readable command & flag schema.
- **Dry-run previews**: `--dry-run` prints the exact HTTP request (with redacted auth headers) without sending it.
- **Deterministic exit codes**:
  - `0` — Success
  - `1` — General / server error
  - `2` — Usage / validation error
  - `3` — Auth / permission error (`401`, `403`, missing key)
  - `4` — Not found (`404`)
  - `5` — Rate limit / network error (`429`, connection failure)

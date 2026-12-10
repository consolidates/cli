# consolidate

Command-line interface for the [Consolidate](https://consolidate.sh) API.

## Install

```bash
brew install consolidate
```

Or with Bun / npm:

```bash
bun add -g @consolidates/cli
# or
npm install -g @consolidates/cli
```

Build from source:

```bash
bun install
bun run build
./dist/consolidate --help
```

## Authentication

```bash
# Interactive login (masked key input + verification)
consolidate login

# Non-interactive login
consolidate login --api-key sk_live_... --profile prod

# Or via environment variables
export CONSOLIDATE_API_KEY=sk_live_...
export CONSOLIDATE_API_URL=https://consolidate.sh

# Check active profile and connectivity
consolidate whoami
```

## Interactive Mode

Running `consolidate` with no arguments in a TTY opens an inline session in the normal terminal buffer:

- Type `/` for slash commands (`/orders`, `/customers`, `/events`, `/webhooks`, `/api`, `/profile`, `/help`, `/clear`, `/exit`)
- Press `Tab` for command and action completion
- Use `↑` / `↓` for command history (`~/.config/consolidate/history`)

## Commands

```bash
# Resources
consolidate orders list --status confirmed --limit 20
consolidate orders get 1042
consolidate customers create --first-name Maya --email maya@studio.co
consolidate products list --all --jsonl
consolidate inventory levels --location-id <uuid>

# Raw /api/v1 requests
consolidate api GET /orders?limit=5
consolidate api POST /customers -f first_name=Maya -f email=maya@studio.co

# Live domain event stream
consolidate events listen --type order.paid,customer.created

# Forward live events to localhost with HMAC-SHA256 signatures
consolidate webhooks listen --forward-to http://localhost:3000/webhooks

# Shell completions
consolidate completion zsh > ~/.zsh/completions/_consolidate
```

## Scripting & Automation

- **JSON output**: Outputs JSON automatically when stdout is not a TTY. Force with `--json`, `--jsonl`, or `-q` (IDs only).
- **Non-interactive safety**: Never prompts when stdin is not a TTY or when `--no-input` / `--yes` is set.
- **Schema introspection**: `consolidate schema` (or `consolidate --help --json`) prints the full JSON command and flag schema.
- **Dry runs**: `--dry-run` prints the HTTP request with redacted auth headers without sending it.
- **Exit codes**:
  - `0` — Success
  - `1` — General or server error
  - `2` — Usage or validation error
  - `3` — Authentication or permission error (`401`, `403`, missing key)
  - `4` — Not found (`404`)
  - `5` — Rate limit or network error (`429`, connection failure)

## License

MIT

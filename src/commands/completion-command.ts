import { RESOURCE_CATALOG } from "../catalog/resources";
import { usageError } from "../exit-codes";
import type { OutputOptions } from "../ui/output";

const TOP_LEVEL_COMMANDS = [
  "login",
  "logout",
  "whoami",
  "auth",
  "config",
  "profile",
  "api",
  "schema",
  "completion",
  "help",
  ...RESOURCE_CATALOG.map((r) => r.name),
];

function generateZsh(): string {
  const resourceCases = RESOURCE_CATALOG.map((r) => {
    const actions = r.actions.map((a) => `'${a.name}:${a.summary.replace(/'/g, "")}'`);
    if (r.name === "events") actions.push("'listen:Stream live domain events'");
    if (r.name === "webhooks") actions.push("'listen:Forward live events to localhost'");
    return `      ${r.name})\n        _values 'action' ${actions.join(" ")}\n        ;;`;
  }).join("\n");

  const topLevelList = [
    "'login:Authenticate with an API key'",
    "'logout:Remove stored credentials'",
    "'whoami:Show active profile and API status'",
    "'auth:Manage authentication'",
    "'config:View or edit CLI configuration'",
    "'profile:Manage saved profiles'",
    "'api:Make raw requests to /api/v1'",
    "'schema:Print machine-readable CLI schema'",
    "'completion:Generate shell completions'",
    ...RESOURCE_CATALOG.map((r) => `'${r.name}:${r.summary.replace(/'/g, "")}'`),
  ].join(" ");

  return `#compdef consolidate

_consolidate() {
  local -a commands
  if (( CURRENT == 2 )); then
    _values 'command' ${topLevelList}
    return
  fi

  if (( CURRENT == 3 )); then
    case "$words[2]" in
${resourceCases}
      auth)
        _values 'subcommand' 'status:Show auth status' 'login:Authenticate' 'logout:Log out' 'switch:Switch active profile'
        ;;
      config)
        _values 'subcommand' 'list:Show config' 'get:Get a key' 'set:Set a key' 'unset:Remove a key'
        ;;
      profile)
        _values 'subcommand' 'list:List profiles' 'use:Switch profile' 'delete:Delete profile'
        ;;
      completion)
        _values 'shell' 'zsh' 'bash' 'fish'
        ;;
    esac
  fi
}

compdef _consolidate consolidate
`;
}

function generateBash(): string {
  const cases = RESOURCE_CATALOG.map((r) => {
    const actions = r.actions.map((a) => a.name);
    if (r.name === "events" || r.name === "webhooks") actions.push("listen");
    return `    ${r.name}) COMPREPLY=( $(compgen -W "${actions.join(" ")}" -- "$cur") ); return ;;`;
  }).join("\n");

  return `_consolidate_completions() {
  local cur prev
  COMPREPLY=()
  cur="\${COMP_WORDS[COMP_CWORD]}"
  prev="\${COMP_WORDS[COMP_CWORD-1]}"

  if [[ \${COMP_CWORD} -eq 1 ]]; then
    COMPREPLY=( $(compgen -W "${TOP_LEVEL_COMMANDS.join(" ")}" -- "$cur") )
    return
  fi

  case "\${COMP_WORDS[1]}" in
${cases}
    auth) COMPREPLY=( $(compgen -W "status login logout switch" -- "$cur") ); return ;;
    config) COMPREPLY=( $(compgen -W "list get set unset" -- "$cur") ); return ;;
    profile) COMPREPLY=( $(compgen -W "list use delete" -- "$cur") ); return ;;
    completion) COMPREPLY=( $(compgen -W "zsh bash fish" -- "$cur") ); return ;;
  esac
}

complete -F _consolidate_completions consolidate
`;
}

function generateFish(): string {
  const lines: string[] = [
    "# Fish completions for consolidate",
    "complete -c consolidate -f",
  ];
  for (const cmd of TOP_LEVEL_COMMANDS) {
    lines.push(`complete -c consolidate -n "__fish_use_subcommand" -a "${cmd}"`);
  }
  for (const r of RESOURCE_CATALOG) {
    const actions = r.actions.map((a) => a.name);
    if (r.name === "events" || r.name === "webhooks") actions.push("listen");
    for (const a of actions) {
      lines.push(`complete -c consolidate -n "__fish_seen_subcommand_from ${r.name}" -a "${a}"`);
    }
  }
  return lines.join("\n") + "\n";
}

export function runCompletionCommand(shell: string | undefined, output: OutputOptions): void {
  switch (shell) {
    case "zsh":
      output.stdout.write(generateZsh());
      return;
    case "bash":
      output.stdout.write(generateBash());
      return;
    case "fish":
      output.stdout.write(generateFish());
      return;
    default:
      throw usageError(
        `Specify a shell: zsh, bash, or fish.`,
        "Example: consolidate completion zsh > ~/.zsh/completions/_consolidate",
      );
  }
}

import { CLEAR_LINE, CLEAR_TO_END, HIDE_CURSOR, SHOW_CURSOR, SYNC_END, SYNC_START, style } from "./ansi";
import { usageError } from "../exit-codes";

export interface PromptIO {
  stdin: NodeJS.ReadStream;
  stdout: NodeJS.WriteStream;
}

function defaultIO(): PromptIO {
  return { stdin: process.stdin, stdout: process.stdout };
}

function assertInteractive(io: PromptIO, flagHint?: string): void {
  if (!io.stdin.isTTY || !io.stdout.isTTY) {
    throw usageError(
      "Interactive prompt requested in a non-interactive terminal.",
      flagHint ?? "Pass the required value via flags or environment variables.",
    );
  }
}

/** Inline text input (supports masked password/API key mode). */
export async function promptText(
  label: string,
  options: {
    defaultValue?: string;
    placeholder?: string;
    mask?: boolean;
    validate?: (value: string) => string | undefined;
    io?: PromptIO;
  } = {},
): Promise<string> {
  const io = options.io ?? defaultIO();
  assertInteractive(io);

  return new Promise<string>((resolve, reject) => {
    let value = options.defaultValue ?? "";
    let errorMsg: string | undefined;

    const wasRaw = Boolean(io.stdin.isRaw);
    io.stdin.setRawMode(true);
    io.stdin.resume();

    const render = () => {
      const shown = options.mask ? "•".repeat(value.length) : value;
      const placeholder =
        value.length === 0 && options.placeholder ? style.muted(options.placeholder) : "";
      const errSuffix = errorMsg ? `  ${style.danger(errorMsg)}` : "";
      io.stdout.write(
        `${SYNC_START}${CLEAR_LINE}${style.brand("❯")} ${style.bold(label)} ${shown}${placeholder}${errSuffix}${SYNC_END}`,
      );
    };

    const cleanup = () => {
      io.stdin.off("data", onData);
      io.stdin.setRawMode(wasRaw);
      io.stdin.pause();
    };

    const onData = (chunk: Buffer) => {
      const key = chunk.toString("utf8");
      if (key === "\x03") {
        // Ctrl+C
        cleanup();
        io.stdout.write("\n");
        reject(usageError("Cancelled."));
        return;
      }
      if (key === "\r" || key === "\n") {
        const trimmed = value.trim();
        const err = options.validate?.(trimmed);
        if (err) {
          errorMsg = err;
          render();
          return;
        }
        cleanup();
        const finalShown = options.mask
          ? style.muted(trimmed ? `${trimmed.slice(0, 6)}${"•".repeat(Math.max(4, trimmed.length - 6))}` : "")
          : style.accent(trimmed);
        io.stdout.write(`${CLEAR_LINE}${style.success("✓")} ${style.bold(label)} ${finalShown}\n`);
        resolve(trimmed);
        return;
      }
      if (key === "\x7f" || key === "\b") {
        value = value.slice(0, -1);
        errorMsg = undefined;
        render();
        return;
      }
      // Ignore escape sequences (arrows, etc.)
      if (key.startsWith("\x1b")) return;
      // Support pasted text
      const printable = key.replace(/[\r\n]/g, "");
      if (printable.length > 0) {
        value += printable;
        errorMsg = undefined;
        render();
      }
    };

    io.stdin.on("data", onData);
    render();
  });
}

/** Inline yes/no confirmation prompt. */
export async function promptConfirm(
  message: string,
  options: { defaultValue?: boolean; io?: PromptIO } = {},
): Promise<boolean> {
  const io = options.io ?? defaultIO();
  assertInteractive(io, "Pass --yes to confirm non-interactively.");

  const hint = options.defaultValue ? "Y/n" : "y/N";
  const answer = await promptText(`${message} (${hint})`, {
    placeholder: "",
    io,
  });
  if (answer === "") return Boolean(options.defaultValue);
  return answer.toLowerCase().startsWith("y");
}

export interface SelectOption<T = string> {
  value: T;
  label: string;
  hint?: string;
}

/** Inline arrow-key selector (renders in normal scrollback, cleans up cleanly). */
export async function promptSelect<T = string>(
  label: string,
  choices: Array<SelectOption<T>>,
  options: { io?: PromptIO } = {},
): Promise<T> {
  const io = options.io ?? defaultIO();
  assertInteractive(io);
  if (choices.length === 0) {
    throw usageError("No options available to select.");
  }

  return new Promise<T>((resolve, reject) => {
    let index = 0;
    let renderedLines = 0;

    const wasRaw = Boolean(io.stdin.isRaw);
    io.stdin.setRawMode(true);
    io.stdin.resume();
    io.stdout.write(HIDE_CURSOR);

    const clearPrevious = () => {
      if (renderedLines > 0) {
        io.stdout.write(`\x1b[${renderedLines}A\r${CLEAR_TO_END}`);
      }
    };

    const render = () => {
      const out: string[] = [
        `${style.brand("❯")} ${style.bold(label)} ${style.muted("(↑/↓ move · Enter select · Esc cancel)")}`,
      ];
      for (let i = 0; i < choices.length; i++) {
        const c = choices[i];
        const active = i === index;
        const pointer = active ? style.brand("▸") : " ";
        const text = active ? style.bold(c.label) : style.muted(c.label);
        const hint = c.hint ? `  ${style.subtle(c.hint)}` : "";
        out.push(`  ${pointer} ${text}${hint}`);
      }
      io.stdout.write(SYNC_START);
      clearPrevious();
      io.stdout.write(out.join("\n") + "\n");
      io.stdout.write(SYNC_END);
      renderedLines = out.length;
    };

    const cleanup = () => {
      io.stdin.off("data", onData);
      io.stdin.setRawMode(wasRaw);
      io.stdin.pause();
      io.stdout.write(SHOW_CURSOR);
    };

    const onData = (chunk: Buffer) => {
      const key = chunk.toString("utf8");
      if (key === "\x03" || key === "\x1b") {
        cleanup();
        clearPrevious();
        reject(usageError("Cancelled."));
        return;
      }
      if (key === "\x1b[A" || key === "k") {
        index = (index - 1 + choices.length) % choices.length;
        render();
        return;
      }
      if (key === "\x1b[B" || key === "j") {
        index = (index + 1) % choices.length;
        render();
        return;
      }
      if (key === "\r" || key === "\n") {
        const chosen = choices[index];
        cleanup();
        clearPrevious();
        io.stdout.write(`${style.success("✓")} ${style.bold(label)} ${style.accent(chosen.label)}\n`);
        resolve(chosen.value);
      }
    };

    io.stdin.on("data", onData);
    render();
  });
}

import { CLEAR_LINE, style } from "./ansi";

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

export interface Spinner {
  update(text: string): void;
  succeed(text?: string): void;
  fail(text?: string): void;
  stop(): void;
}

const NOOP_SPINNER: Spinner = {
  update() {},
  succeed() {},
  fail() {},
  stop() {},
};

export function createSpinner(
  initialText: string,
  options: {
    enabled?: boolean;
    stream?: NodeJS.WriteStream;
  } = {},
): Spinner {
  const stream = options.stream ?? process.stderr;
  const enabled = options.enabled ?? Boolean(stream.isTTY);
  if (!enabled) return NOOP_SPINNER;

  let text = initialText;
  let frameIndex = 0;
  let stopped = false;

  const render = () => {
    const frame = style.brand(FRAMES[frameIndex % FRAMES.length]);
    stream.write(`${CLEAR_LINE}${frame} ${style.muted(text)}`);
    frameIndex++;
  };

  render();
  const timer = setInterval(render, 80);

  const clear = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    stream.write(CLEAR_LINE);
  };

  return {
    update(nextText: string) {
      text = nextText;
      if (!stopped) render();
    },
    succeed(finalText?: string) {
      clear();
      if (finalText) {
        stream.write(`${style.success("✓")} ${finalText}\n`);
      }
    },
    fail(finalText?: string) {
      clear();
      if (finalText) {
        stream.write(`${style.danger("✕")} ${finalText}\n`);
      }
    },
    stop() {
      clear();
    },
  };
}

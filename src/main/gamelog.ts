/**
 * A chat line ("[12:34:56] [Render thread/INFO]: [CHAT] <Steve> hi"): anyone's words, so never read as what the game does.
 * The same for what a world open to others says about its guests ("[Server thread/INFO]: Steve lost connection: …", their
 * chat): only its start and its end are the player's own.
 */
export const isChatLine = (line: string) => line.includes('[CHAT]') || /\[Server thread\/\w+\](?: \[[^\]]*\])?: (?!Starting |Stopping server)/.test(line);

const EVENT_END = '</log4j:Event>';

/**
 * Where the event starting at `start` ends, or -1 when it is not whole yet. What a CDATA part holds is passed
 * over: a player can write the end tag in the chat, and the rest of the message would come out as the game's own line.
 */
function eventEnd(text: string, start: number): number {
  for (let at = start; ;) {
    const end = text.indexOf(EVENT_END, at);
    const cdata = text.indexOf('<![CDATA[', at);
    if (cdata === -1 || (end !== -1 && end < cdata)) return end;
    const closed = text.indexOf(']]>', cdata);
    if (closed === -1) return -1;
    at = closed + 3;
  }
}

/**
 * Mojang's log4j config (versions 1.7+) prints events as XML on stdout. This
 * turns that stream into readable lines like the official launcher:
 *   [12:34:56] [Render thread/INFO]: Setting user: Steve
 * Anything that isn't a log4j event (e.g. pre-1.7 plain output) passes through.
 */
export function createLogParser(onLine: (line: string) => void): (chunk: string) => void {
  let buffer = '';

  const cdata = (xml: string, tag: string) => {
    const m = xml.match(new RegExp(`<log4j:${tag}><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></log4j:${tag}>`));
    return m?.[1];
  };
  const attr = (xml: string, name: string) => xml.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? '';

  const emitEvent = (xml: string) => {
    const time = new Date(Number(attr(xml, 'timestamp'))).toLocaleTimeString('pl-PL', { hour12: false });
    const head = `[${time}] [${attr(xml, 'thread')}/${attr(xml, 'level')}]: `;
    const message = cdata(xml, 'Message') ?? '';
    const throwable = cdata(xml, 'Throwable');
    for (const line of `${message}${throwable ? `\n${throwable}` : ''}`.split(/\r?\n/)) {
      if (line) onLine(head + line);
    }
  };

  return (chunk) => {
    buffer += chunk;
    for (;;) {
      const start = buffer.indexOf('<log4j:Event');
      // Flush complete plain-text lines that come before the next event.
      const plainEnd = start === -1 ? buffer.lastIndexOf('\n') : buffer.lastIndexOf('\n', start);
      if (plainEnd >= 0) {
        buffer.slice(0, plainEnd).split(/\r?\n/).filter((l) => l.trim()).forEach(onLine);
        buffer = buffer.slice(plainEnd + 1);
        continue;
      }
      if (start === -1) return;
      const end = eventEnd(buffer, start);
      if (end === -1) return; // wait for the rest of the event
      emitEvent(buffer.slice(start, end));
      buffer = buffer.slice(end + EVENT_END.length);
    }
  };
}

/**
 * Game log lines for the launcher window, sent together every `delayMs`: a big modpack prints
 * thousands of lines in a few seconds, and one message (and one page update) per line made the
 * launcher stutter. `flush()` sends what is waiting at once (before "the game closed").
 */
export function createLineBatcher(send: (lines: string[]) => void, delayMs = 50) {
  let lines: string[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (!lines.length) return;
    const batch = lines;
    lines = [];
    send(batch);
  };
  return {
    push(line: string) {
      lines.push(line);
      timer ??= setTimeout(flush, delayMs);
    },
    flush,
  };
}

/** How many lines of a running game a console window opened later starts with (the Play screen keeps as many). */
export const CONSOLE_KEPT_LINES = 2000;

/** Keeps the newest `max` lines after adding a batch (a long session would otherwise grow without end). */
export function keepLast(lines: string[], added: string[], max = CONSOLE_KEPT_LINES): string[] {
  lines.push(...added);
  if (lines.length > max) lines.splice(0, lines.length - max);
  return lines;
}

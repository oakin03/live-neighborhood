export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface Logger {
  debug(msg: string, ...rest: unknown[]): void;
  info(msg: string, ...rest: unknown[]): void;
  warn(msg: string, ...rest: unknown[]): void;
  error(msg: string, ...rest: unknown[]): void;
  child(scope: string): Logger;
}

let globalLevel: LogLevel = 'info';
export function setLogLevel(level: LogLevel): void {
  globalLevel = level;
}

export function createLogger(scope = 'halay'): Logger {
  const out =
    (level: LogLevel) =>
    (msg: string, ...rest: unknown[]) => {
      if (ORDER[level] < ORDER[globalLevel]) return;
      const time = new Date().toISOString().slice(11, 19);
      const line = `[${time}] ${level.toUpperCase().padEnd(5)} [${scope}] ${msg}`;
      if (level === 'error') console.error(line, ...rest);
      else if (level === 'warn') console.warn(line, ...rest);
      else console.log(line, ...rest);
    };
  return {
    debug: out('debug'),
    info: out('info'),
    warn: out('warn'),
    error: out('error'),
    child: (s: string) => createLogger(`${scope}:${s}`),
  };
}

/** Testlerde sessiz logger. */
export const silentLogger: Logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
  child() {
    return silentLogger;
  },
};

// One JSON line per event. Callers pass facts, never secrets: no access code, no API key, no
// request headers, no user text.

export type Logger = (event: string, fields?: Record<string, string | number | boolean>) => void;

export function consoleLogger(): Logger {
  return (event, fields = {}) => {
    console.log(JSON.stringify({ time: new Date().toISOString(), event, ...fields }));
  };
}

/**
 * Ctrl+C or a closed terminal stops the conversation, and the script still finishes its own work.
 * A second Ctrl+C ends the process at once.
 */
export function stopOnSignal(afterwards: string): AbortSignal {
  const stop = new AbortController();
  const onSignal = () => {
    if (!stop.signal.aborted) {
      console.log(`\nStopping. ${afterwards}`);
      stop.abort();
    }
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  // A closing terminal sends this more than once, and what is printed after it fails to write:
  // neither may end the process before that work.
  process.on("SIGHUP", onSignal);
  for (const stream of [process.stdout, process.stderr]) {
    stream.on("error", () => undefined);
  }
  return stop.signal;
}

// The access code travels in the link's fragment (`#code=…`): a fragment is not sent to the
// server and does not land in a proxy's log.

interface AddressBar {
  readonly hash: string;
  readonly pathname: string;
  readonly search: string;
}

interface AddressHistory {
  replaceState(data: unknown, unused: string, url: string): void;
}

/**
 * Reads the code and removes it from the address bar, so it is not copied along with the
 * address or kept in the browser's history. The caller keeps it in memory only.
 */
export function takeAccessCode(location: AddressBar, history: AddressHistory): string | undefined {
  const code = new URLSearchParams(location.hash.replace(/^#/, "")).get("code");
  if (code === null || code === "") {
    return undefined;
  }
  history.replaceState(null, "", location.pathname + location.search);
  return code;
}

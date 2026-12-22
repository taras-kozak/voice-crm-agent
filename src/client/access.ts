// The access code travels in the link's fragment (`#code=…`): a fragment is not sent to the
// server and does not land in a proxy's log.
import { MAX_ACCESS_CODE_LENGTH } from "../server/start-call-limits.ts";

interface AddressBar {
  readonly hash: string;
  readonly pathname: string;
  readonly search: string;
}

interface AddressHistory {
  replaceState(data: unknown, unused: string, url: string): void;
}

/**
 * One `name=value` pair of the fragment, percent-decoded. Not `URLSearchParams`: it reads `+`
 * as a space, and the page passes on what the link holds, right or wrong.
 */
function fragmentValue(hash: string, name: string): string | undefined {
  for (const pair of hash.replace(/^#/, "").split("&")) {
    const [key, ...rest] = pair.split("=");
    if (key === name) {
      const raw = rest.join("=");
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return undefined;
}

/**
 * Reads the code and removes it from the address bar and from this page's history entry, so it
 * is not copied along with the address. The browser's history list may still hold the link as
 * it was opened. The caller keeps the code in memory only. A code longer than the server
 * accepts is dropped: the call then starts without one and the server answers `denied`.
 */
export function takeAccessCode(location: AddressBar, history: AddressHistory): string | undefined {
  const code = fragmentValue(location.hash, "code");
  if (code === undefined || code === "") {
    return undefined;
  }
  history.replaceState(null, "", location.pathname + location.search);
  return code.length > MAX_ACCESS_CODE_LENGTH ? undefined : code;
}

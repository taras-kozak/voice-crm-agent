// Who is calling, as far as an address tells: the limits per address count by it. It is never logged.
import { BlockList, isIP, isIPv4 } from "node:net";

const LOCAL = new BlockList();
LOCAL.addSubnet("10.0.0.0", 8);
LOCAL.addSubnet("127.0.0.0", 8);
LOCAL.addSubnet("169.254.0.0", 16);
LOCAL.addSubnet("172.16.0.0", 12);
LOCAL.addSubnet("192.168.0.0", 16);
LOCAL.addAddress("::1", "ipv6");
LOCAL.addSubnet("fc00::", 7, "ipv6");
LOCAL.addSubnet("fe80::", 10, "ipv6");

function isLocal(address: string): boolean {
  return LOCAL.check(address, isIPv4(address) ? "ipv4" : "ipv6");
}

/**
 * An IPv4 address can come written as an IPv6 one, and an IPv6 one can name a network card after
 * `%`. Anything that is no address is dropped.
 */
function parse(text: string | undefined): string | undefined {
  const address =
    text
      ?.trim()
      .replace(/%.*$/u, "")
      .replace(/^::ffff:(?=\d+\.)/iu, "") ?? "";
  return isIP(address) === 0 ? undefined : address;
}

/** A home or an office gets a whole /64 of IPv6 addresses, so those count as one. */
function network(address: string): string {
  if (isIPv4(address)) {
    return address;
  }
  // The URL parser writes every IPv6 address in one way.
  const [head = "", tail] = new URL(`http://[${address}]`).hostname.slice(1, -1).split("::");
  const groups = head.split(":").filter((group) => group !== "");
  const after = tail?.split(":").filter((group) => group !== "") ?? [];
  const zeros = Array.from({ length: 8 - groups.length - after.length }, () => "0");
  return [...groups, ...zeros, ...after].slice(0, 4).join(":");
}

/**
 * The address a connection comes from, or undefined when it is not known: on a local server, or when
 * the network in front of it hides the visitors. A proxy on this machine names the visitor last in
 * `X-Forwarded-For`; from anyone else that header is only a claim.
 */
export function callerAddress(
  peer: string | undefined,
  forwardedFor: string | string[] | undefined,
): string | undefined {
  const direct = parse(peer);
  if (direct === undefined) {
    return undefined;
  }
  const address = isLocal(direct)
    ? parse(
        String(forwardedFor ?? "")
          .split(",")
          .at(-1),
      )
    : direct;
  return address === undefined || isLocal(address) ? undefined : network(address);
}

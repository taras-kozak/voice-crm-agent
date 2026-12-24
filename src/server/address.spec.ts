import { describe, expect, it } from "vitest";

import { callerAddress } from "./address.ts";

const LOCAL_PEER = "127.0.0.1";
const VISITOR = "198.51.100.7";

describe("callerAddress", () => {
  it.each([
    {
      title: "the peer itself when it is not a local proxy",
      peer: "203.0.113.5",
      forwardedFor: VISITOR,
      expected: "203.0.113.5",
    },
    {
      title: "the last address a local proxy names",
      peer: LOCAL_PEER,
      forwardedFor: `203.0.113.9, ${VISITOR}`,
      expected: VISITOR,
    },
    {
      title: "an IPv4 address written as an IPv6 one",
      peer: `::ffff:${LOCAL_PEER}`,
      forwardedFor: `::ffff:${VISITOR}`,
      expected: VISITOR,
    },
  ])("takes $title", ({ peer, forwardedFor, expected }) => {
    expect(callerAddress(peer, forwardedFor)).toBe(expected);
  });

  it.each([
    { proxy: "in another container, as deployed", peer: "172.18.0.2" },
    { proxy: "in a 192.168 network", peer: "192.168.1.10" },
    { proxy: "at an IPv4 link-local address", peer: "169.254.1.1" },
    { proxy: "in a 10 network", peer: "10.0.0.8" },
    { proxy: "at the IPv6 loopback address", peer: "::1" },
    { proxy: "at an IPv6 unique local address", peer: "fd00::1" },
    { proxy: "at an IPv6 link-local address", peer: "fe80::1%eth0" },
  ])("takes the visitor's address from a proxy $proxy", ({ peer }) => {
    expect(callerAddress(peer, VISITOR)).toBe(VISITOR);
  });

  it("counts the IPv6 addresses of one /64 as one, however they are written", () => {
    const [first, ...sameNetwork] = [
      "2001:db8:1:2::1",
      "2001:0DB8:1:2:ffff:0:0:9",
      "2001:db8:1:2::1%eth0",
    ].map((address) => callerAddress(LOCAL_PEER, address));
    const otherNetwork = callerAddress(LOCAL_PEER, "2001:db8:1:3::1");

    expect(first).toBeDefined();
    expect(sameNetwork).toEqual([first, first]);
    expect(otherNetwork).toBeDefined();
    expect(otherNetwork).not.toBe(first);
  });

  it("counts the addresses of one /64 as one when its own zeros are left out", () => {
    const first = callerAddress(LOCAL_PEER, "2001:db8::1");
    const second = callerAddress(LOCAL_PEER, "2001:db8::2");

    expect(first).toBeDefined();
    expect(second).toBe(first);
  });

  it.each([
    { title: "a local peer sends no header", peer: LOCAL_PEER, forwardedFor: undefined },
    { title: "the header holds a word", peer: LOCAL_PEER, forwardedFor: "unknown" },
    { title: "the header holds a port too", peer: LOCAL_PEER, forwardedFor: `${VISITOR}:443` },
    { title: "the header is out of range", peer: LOCAL_PEER, forwardedFor: "999.1.1.1" },
    { title: "the header names a private address", peer: LOCAL_PEER, forwardedFor: "10.0.0.8" },
    { title: "the peer is missing", peer: undefined, forwardedFor: VISITOR },
    { title: "the peer is no address", peer: "garbage", forwardedFor: VISITOR },
  ])("knows no address when $title", ({ peer, forwardedFor }) => {
    expect(callerAddress(peer, forwardedFor)).toBeUndefined();
  });
});

## Decisions

- **One call and half an hour.** With two places, one call for each address leaves a place for somebody else. The half hour is three calls of full length, enough to try the demo well.
- **Also for a visitor's own key.** The places are what runs out, whoever pays for the model.
- **The address comes from our own proxy only.** The header `X-Forwarded-For` counts when the connection comes from a local address, as Caddy's does, and of its values only the last one, which the proxy wrote. From anywhere else the header is a claim.
- **An address that is not known has no limit.** On a local server there is none. If the network in front of the server hid the visitors, all of them would look like one, and one call would close the demo for everybody. The log's `addressKnown` shows when that happens.
- **A /64 of IPv6 counts as one address.** One connection at home gets that many.
- **In memory.** A restart forgets the counts, as it does with the daily budget.
- **Not in Caddy.** Its rate limiting is a separate plugin, and it knows nothing of how long a call lasts.

## Risks / Trade-offs

- People behind one address, in an office or on some mobile networks, share the one call. The page tells them so.
- Someone with many addresses can still take both places. That needs more than a script on one machine.

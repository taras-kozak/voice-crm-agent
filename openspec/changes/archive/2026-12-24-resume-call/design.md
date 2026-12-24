## Context

A call was one WebSocket: the socket's end was the call's end. The browser, the agent and the history live on the server, so a new connection has all it needs to go on, provided that both sides agree on what the other one received.

## Decisions

### The page counts, and the other side repeats the rest

A cut connection loses what was on its way, in both directions, and neither side knows what. Each side keeps the messages it sent in this call, and counts the ones it received. On the return the page sends its count with `resume_call`, the server answers with its own in `call_resumed`, and each side sends again what the other lacks. A WebSocket delivers in order, so a count says exactly which messages arrived, and no message needs a number.
Frames, frame confirmations and the page's pings are not counted: an old one is worth nothing.
Alternative: only take the new socket and go on. Rejected: a lost "yes" or a lost `speech_done` leaves the agent and the user with two different conversations, and a sentence the user never got would count as said.

### The page asks whether the server is still there

A browser does not close a WebSocket when the network goes, and shows the page no ping of the server. So the page sends `ping` every 4 seconds. When nothing at all has arrived for two rounds after a ping, it gives the connection up and opens another. The browser's `offline` event does the same at once.
Alternative: rely on the `close` event. Rejected: it can take minutes, or come only with the next message.

### Which end is an outage

The server keeps the call when the connection ended without a close message (code 1006), or when the page closed it with its own code 4000: the page noticed the outage first and is about to return. A closed or reloaded tab sends one, so its place is free at once, as before. A connection that the server closes itself is no outage either, and neither is one it cuts because the page leaves too much text unread.

### 30 seconds

The page tries for 30 seconds from the moment it notices, about 10 seconds after the outage began. The server notices through its own ping after 20 to 40 seconds, or when the page returns, and keeps the call for 30 seconds from then, so it never gives up before the page does. Until then the call holds one of the few places, which is why the time is not longer. End call during an outage cannot reach the server, so that call holds its place until the time is over, too. The call also counts as its address's open one: whoever gave up and starts a new call at once can get `address_open` for up to a minute, and the page says to try again then. Letting them in would need the old call's secret with `start_call`; it is not worth that while the wait is this short.

### The way back is a secret

`call_started` carries 192 random bits. Whoever has them gets the call, so they are never logged, stored or put in an address. The page keeps them in memory, so a reload starts a new call. The `Origin` check holds for the new connection as well.

### The agent does not learn of the outage

It goes on with the actions it began, and its sentences wait for a report as long as they do for a page that sends none. Its sentences are spoken after the return. The rule for a save stays as it was: the user has seen the form as it is now, filled on the screen or read back, and then said yes.

### Speech that was being written down

Audio is not repeated. What the user said into the cut is given to the agent in the browser's own words, as whenever the model gives no text, and the server forgets the pieces it had.

### A clicked save is finished first

Before the browser context is closed, the session waits for the agent to report a clicked save, for up to 15 seconds. The agent logs how it ended, without the contact's details. No page is there to be told, or the user has left.

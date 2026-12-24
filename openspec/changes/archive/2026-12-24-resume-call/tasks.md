## 1. Server

- [x] 1.1 Keep a call for 30 seconds after its connection was cut, and give it to a page that returns with its secret
- [x] 1.2 Repeat what the page did not receive, and show it the current screen
- [x] 1.3 Finish a clicked save before the browser is closed, and log its outcome (7.4 of `add-voice-contact-agent`)

## 2. Page

- [x] 2.1 Notice a silent connection and the browser's `offline`
- [x] 2.2 Return to the call, repeat what the server did not receive, and tell the user what happens
- [x] 2.3 Use the browser's own words for speech that the outage cut

## 3. Proof

- [x] 3.1 Integration tests through the call server and the page
- [ ] 3.2 A call by voice with the Wi-Fi turned off for 15 seconds

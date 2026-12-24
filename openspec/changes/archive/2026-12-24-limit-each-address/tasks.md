## 1. Server

- [x] 1.1 Tell a caller's address, from the proxy when there is one
- [x] 1.2 One call at a time and half an hour within an hour for each address
- [x] 1.3 Ten WebSocket connections for each address
- [x] 1.4 Log whether the address was known
- [x] 1.5 Three places for calls

## 2. Page and documents

- [x] 2.1 Say which limit stopped the call
- [x] 2.2 Say after silence and after the time limit that a new call can be started
- [x] 2.3 README and `docs/deploy.md`

## 3. Checks

- [x] 3.1 Tests for each scenario
- [x] 3.2 After the deploy: `addressKnown` is true, and a second call from the same network is refused

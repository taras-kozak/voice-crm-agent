## MODIFIED Requirements

### Requirement: Navigation stays inside the demo

The driver MUST accept a record id only when it matches the EspoCRM id format (letters and digits, up to 24 characters; the demo's ids have 17), MUST encode search text before it enters a URL, and MUST NOT navigate to an address outside the configured EspoCRM URL, by a redirect or in a window the CRM opens either. A request the driver cannot answer SHALL fail alone: it MUST NOT end the server or another call.

#### Scenario: Id that is not an id

- **WHEN** `openRecord` receives `../../Admin` or a full URL
- **THEN** the action fails with "not a record id", and the browser does not navigate

#### Scenario: Redirect out of the CRM

- **WHEN** a page inside the CRM answers a main-frame navigation with a redirect, at any hop, to an address outside the configured EspoCRM URL
- **THEN** the navigation is blocked before the browser follows it

#### Scenario: Redirect that changes its answer

- **WHEN** a hop inside the CRM redirects inside the CRM the first time it is asked and outside it every time after
- **THEN** the browser follows the answer that was checked, the hop is asked once, and the other site is never asked

#### Scenario: Page that opens a window

- **WHEN** a page of the CRM opens a new window, inside the CRM or outside it
- **THEN** an address outside the CRM is blocked, and the call and the server go on

## ADDED Requirements

### Requirement: The page can be seen by people with weak sight

The page's text SHALL have a contrast of at least 4.5 to 1 with what is behind it, words that are still being recognized included. The ring around the control that has focus, and the edge of a text field, SHALL have a contrast of at least 3 to 1 with what is beside them. Disabled controls are exempt. An automatic check against WCAG 2.2 A and AA SHALL find no fault on the page before a call, with the key panel open, and during a call.

#### Scenario: Automatic check

- **WHEN** the page is checked before a call, with the key panel open, or in a call whose transcript holds lines of every kind
- **THEN** the check finds no fault

#### Scenario: Moving with the keyboard

- **WHEN** the user moves to a control with Tab
- **THEN** a ring with a contrast of at least 3 to 1 shows where they are

#### Scenario: Finding the text field

- **WHEN** a text field can be typed into
- **THEN** its edge has a contrast of at least 3 to 1 with the page behind it

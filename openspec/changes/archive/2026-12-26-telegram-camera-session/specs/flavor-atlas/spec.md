## ADDED Requirements

### Requirement: Enter the app from a private Telegram chat
The test bot SHALL offer an HTTPS Web App button in its default menu and in replies to new private /app and /start commands while the local responder is running.

#### Scenario: Open a test build without Main Mini App support
- **WHEN** a reader uses the menu or sends an eligible new private command
- **THEN** the button opens the published build, and links shared from this edition use public HTTPS routes
- **AND** the responder ignores old messages, groups, forwarded commands and normal chat, and keeps its token and chat data outside the site

### Requirement: Reuse the embedded camera in the foreground
The atlas SHALL request video only on a reader action and offer a visibly paused session with disabled video tracks for at most 60 seconds after reading a confirmed package or pressing pause.

#### Scenario: Read a second package
- **WHEN** the embedded reader is replaced with a package result and the reader asks to scan again during the pause
- **THEN** reactivate the same live track without requesting another stream or saving permission state

#### Scenario: Finish or leave
- **WHEN** the user stops the camera, the pause expires, the page is hidden or the Mini App becomes inactive
- **THEN** stop the tracks, discard any late stream and do not automatically restart the camera

#### Scenario: Fallback
- **WHEN** the device denies access or ends a track
- **THEN** allow manual entry and photo selection, with no automatic permission retries

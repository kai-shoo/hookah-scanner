# flavor-atlas Specification

## Purpose

Help adult readers identify and compare flavor profiles by accord, intensity and stage in the web, Telegram and installed apps. Give readers a private, portable tasting diary and give local editors control over which catalog entries, verified packages and submitted reviews are visible.

## Requirements

### Requirement: Flavor discovery
The application SHALL open the flavor catalog first, support positive and negative accord filters and expose a flavor profile with intensities, notes, strength and similar flavors.

#### Scenario: Citrus without cooling
- **WHEN** a reader includes citrus, excludes cooling and opens a matching product
- **THEN** the product describes its main accords and available opening, heart and finish notes, and returning restores the selection

#### Scenario: Find by package
- **WHEN** the embedded scanner returns a confirmed product GTIN
- **THEN** the unique matching flavor opens or the application explains why a manual lookup is needed

#### Scenario: Compare two flavors
- **WHEN** a reader chooses a second flavor to compare with the current one
- **THEN** the comparison shows shared notes, differences at each stage, strength and the two accord intensities on a common scale

#### Scenario: Explore a note through the pyramid
- **WHEN** the reader selects a note in the alphabetical directory or a profile and specifies a stage
- **THEN** count each eligible flavor once, show the matching flavors and related notes, and preserve the stage on return from a card

#### Scenario: Find an exact progression
- **WHEN** a reader chooses an opening, heart or finish note in the pyramid search
- **THEN** only show flavors matching all chosen notes at the specified stages, allow each choice to change and explain when a selection has no matches
- **AND** allow a link to this public selection without including private marks or search history

#### Scenario: Browse a brand and its product lines
- **WHEN** the reader selects a brand or one of its lines
- **THEN** restrict the catalog to that exact combination and restore the selection when the reader returns from a card

#### Scenario: Explore the intensity of a single accord
- **WHEN** a reader filters by one accord and selects a minimum intensity or sorts by that accord
- **THEN** show actual intensities on matching cards, preserve the choice on return and remove the intensity constraint when its accord is removed or replaced

#### Scenario: Slow embedded scanner
- **WHEN** the scanner script is delayed or unavailable
- **THEN** wait for the real file input handler before accepting a photo and offer a retry if the reader cannot initialize

### Requirement: Personal tasting journal
The application SHALL keep personal marks on the device, support editing and removal, and distinguish them from community votes.

#### Scenario: Rate an item
- **WHEN** a reader saves a score and selected notes then reloads the application with storage available
- **THEN** the shelf and taste profile contain the impression, with no automatic submission to a server

#### Scenario: Revisit a flavor
- **WHEN** a reader explicitly records another impression
- **THEN** keep the previous one in the private diary, show both calendar dates, and use only the last saved impression for the taste profile and recommendations
- **AND** editing the current impression does not add a duplicate

#### Scenario: Retrieve and manage past impressions
- **WHEN** a reader searches the diary by text, flavor or note and removes an entry
- **THEN** keep private queries out of shared addresses, confirm removal of only that entry and restore the previous impression when removing the current one
- **AND** preserve undated legacy entries and include repeat impressions in explicit shelf transfers

#### Scenario: Correct a past diary entry
- **WHEN** the reader edits an earlier impression directly in the diary
- **THEN** keep the other impressions and the current taste profile intact and prevent changes to another entry if the diary changed in another tab

#### Scenario: Personalize discovery before rating a flavor
- **WHEN** a reader chooses preferred or excluded accords and strengths
- **THEN** explain the recommendations, respect exclusions and avoid already tried items even with no previous ratings
- **AND** keep these settings on the device, separate from ordinary catalog searches, and allow editing and resetting them

#### Scenario: Concurrent edits
- **WHEN** an impression is modified in another tab while its editor is open
- **THEN** unrelated changes are preserved and a conflicting edit requires the reader to choose which version to keep

#### Scenario: Transfer to a different browser
- **WHEN** a reader chooses a previously downloaded shelf file
- **THEN** preview the number of additions and skipped rows, match unambiguous product identities and add only missing impressions after confirmation

#### Scenario: Independent catalogs on the same origin
- **WHEN** two editorial editions use the same local numeric ID for different flavors
- **THEN** one edition cannot display or modify impressions from the other

### Requirement: Editorial and community controls
The local service SHALL expose only explicitly selected verified products and approved reviews.

#### Scenario: Change visibility
- **WHEN** an editor archives a flavor or revokes publication
- **THEN** its card, verified codes, photos and feedback are no longer available from the reader API

#### Scenario: Curated home
- **WHEN** an editor selects up to four visible profiles for the home carousel
- **THEN** they appear in slot order and hidden profiles stop occupying a slot

#### Scenario: A package entered manually
- **WHEN** an editor verifies an existing package code and weight on a visible flavor
- **THEN** only an unchanged confirmed mapping appears in the reader, and the editor can revoke it

#### Scenario: Moderate an impression
- **WHEN** a reader submits or revises a review
- **THEN** the new text and score are excluded from public totals until approved and only the owner can edit the review

#### Scenario: Review changed in another tab
- **WHEN** a writer updates or deletes an outdated version of their review
- **THEN** preserve the newer state and let the writer reconcile the draft before trying again

#### Scenario: Preview before publishing
- **WHEN** an editor changes accord intensities or stage notes in an unsaved profile
- **THEN** preview the current values without writing to the reader catalog

#### Scenario: Inspect an editorial term
- **WHEN** an editor looks up a note or an accord before renaming it
- **THEN** show the affected flavor profiles and how many of them are visible in the atlas, without changing publication status

#### Scenario: Identify gaps in the public pyramid
- **WHEN** an editor reviews the published atlas
- **THEN** help them find cards with missing stages and open the correct profile without modifying existing data

#### Scenario: Reader feed
- **WHEN** published reviews exist for visible cards
- **THEN** the local home page links to the most recent ones without including pending reviews, private notes or session data

#### Scenario: Editor builds a portable selection
- **WHEN** an editor explicitly downloads the selected cards and prepares a separate static distribution
- **THEN** require a versioned allowlisted projection without reviews, administrative fields or original photos, written outside the checkout with no automatic publication

### Requirement: Portable app
The flavor browser SHALL work on narrow screens, in a Telegram Mini App, and as a self-contained installable web application with relative URLs.

#### Scenario: Visit offline
- **WHEN** the static application has finished installing its offline shell and the origin is offline
- **THEN** opening the app again permits browsing the installed sample or editorial selection and recording local impressions without Telegram or the Rails service

#### Scenario: Check offline availability
- **WHEN** a reader opens the profile of an installable static catalog
- **THEN** report whether the current browser has the catalog and scanner resources and allow preparing the scanner while online without requesting camera permission

#### Scenario: Incomplete offline update
- **WHEN** an installed edition receives a truncated or mismatched catalog during a service worker update
- **THEN** the previous complete edition remains available until a complete retry succeeds

#### Scenario: Direct navigation
- **WHEN** Telegram launches a named flavor via a supported start parameter
- **THEN** open that card and preserve native navigation without requiring access to the user's Telegram identity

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

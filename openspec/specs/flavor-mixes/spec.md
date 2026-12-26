# flavor-mixes Specification

## Purpose

Allow adult readers to explore flavor pairings, compare their proportions, keep private notes across visits and deliberately share only a composition in Telegram, the web app and the installed PWA. Local editors curate separate public examples.

## Requirements

### Requirement: Discover and compose a mix
The application SHALL present a mix hub and allow an adult reader to combine two to five distinct visible flavors with positive whole percentages totaling 100.

#### Scenario: Start with a flavor or a comparison
- **WHEN** a reader opens the composer from a flavor or the comparison of two flavors
- **THEN** the selected flavors appear in order, and the reader can search for others, inspect reasons for a pairing and change the split

#### Scenario: Change proportions
- **WHEN** a component is added, removed or assigned a new share
- **THEN** preserve positive shares and a total of 100, show the individual contributions and provide an equal split action

#### Scenario: Understand the mix
- **WHEN** a reader reviews a saved or draft composition
- **THEN** show common or contrasting characteristics based on available notes and accords and identify estimated information separately from reader feedback

#### Scenario: Pick an idea based on the shelf
- **WHEN** a reader has bookmarked, tried or planned flavors
- **THEN** let them filter the collection by flavors on the personal shelf without claiming that the products are physically available

### Requirement: Keep a private mix book
The application SHALL keep personal mixes distinct from editorial recipes, the single-flavor tasting diary and other editions of the catalog.

#### Scenario: Revisit and revise
- **WHEN** a reader saves a name, composition, optional rating and note, then reloads
- **THEN** the entry is available to edit, copy or delete with confirmation without modifying original ideas or single-flavor ratings

#### Scenario: Recover from unavailable storage or stale data
- **WHEN** browser storage is unavailable or another tab updated a mix
- **THEN** the reader is informed and changes are not silently lost or used for another product

#### Scenario: Transfer the personal collection deliberately
- **WHEN** a reader downloads a private mix backup and selects it in another browser
- **THEN** warn about private data, preview only complete matches, and add new entries only on confirmation without modifying any existing entry or sending the file over the network

### Requirement: Share the composition
The application SHALL offer an explicit share action containing only validated public ingredient identifiers and shares, including an opaque catalog identity check where needed.

#### Scenario: Open inside or outside Telegram
- **WHEN** a shared link is opened in another browser profile or via a Telegram launch parameter
- **THEN** show the original proportions without exposing personal fields or automatically creating a saved entry

#### Scenario: Handle unknown composition
- **WHEN** a link is malformed, refers to missing products or a different catalog
- **THEN** show a recoverable state and do not rewrite stored mixes

#### Scenario: Open from installed app
- **WHEN** an installed static edition is reopened offline after preparation
- **THEN** the mix hub, composer and personal book remain available without a backend

### Requirement: Curate public mixes
Local editors SHALL manage named, ordered public compositions independently from private user data.

#### Scenario: Hide unavailable items
- **WHEN** a mix is hidden, invalid, or a component leaves the visible catalog
- **THEN** it is absent from both the reader feed and explicit export

#### Scenario: Validate a static release
- **WHEN** an authorized snapshot is packaged
- **THEN** accept old catalogs without mixes and reject unrecognized fields, bad totals, duplicate and missing components before writing an output directory

### Requirement: Adapt a mix to the personal shelf
A reader SHALL be able to inspect shelf matches and explicitly try a shelf-based substitution in a private draft without changing a published or saved source.

#### Scenario: Discover matching marks
- **WHEN** a reader with a personal shelf opens an idea, link or personal mix
- **THEN** indicate which components have a shelf entry without claiming the reader owns them or exposing notes or ratings

#### Scenario: Preview a substitution
- **WHEN** the reader selects an unmarked component and a different shelf flavor not used in the composition
- **THEN** explain its similarity to that component or the absence of shared characteristics, preserve the original share and show estimated accord changes before the reader applies it

#### Scenario: Keep and revise a variant
- **WHEN** the reader applies the change, modifies the split or considers another substitution
- **THEN** allow comparison with the original and restoring its composition, leave private fields out of shared links and require an explicit save before writing the variant

#### Scenario: Respect live shelf updates and cancellation
- **WHEN** a choice is cancelled, the proposed option leaves the shelf, or the reader already has a draft
- **THEN** never write a new record or silently discard a draft and keep the original accessible

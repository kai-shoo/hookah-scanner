## ADDED Requirements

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

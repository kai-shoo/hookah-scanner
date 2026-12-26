## Context

A shelf entry represents a favorite, a wish or a past tasting. A shared mix carries component IDs and percentages. Its recipient has a separate shelf and book.

## Decisions

- Match a candidate against the flavor being replaced using the existing similarity ranking. Put alternatives with no shared characteristics last and say so explicitly.
- Compute both profiles with the existing weighted accord model. Sort changed values by the magnitude of the change and retain the original percentages.
- Store the original list only in the open draft. Replacing a component from the detail view creates a private copy. Explicit editing of a personal record keeps the existing conflict checks.
- Recheck the shelf on confirmation. Refresh the badges in place on external changes so a slider or numeric input keeps focus. Show comparison below the actions to avoid moving the save button on blur.

## Verification

Tests cover personal, idea and link sources, cancellation, preserving notes, stale options and private copies. Firefox and WebKit repeat the journey online and after the local server is shut down.

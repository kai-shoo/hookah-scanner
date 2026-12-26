## Context

Readers enter from an ingredient, comparison, collection or shared link. Suggestions explain the relationship using profile data. They do not predict an exact experience.

## Goals / Non-Goals

Support local editing, distinct revisions, optional impressions, deliberate sharing and editor-managed ideas. No user login, automatic sync or third-party product data. The local editor remains outside the public package.

## Decisions

- Ordered parts use `{id,percent}`. Redistribute the unselected shares deterministically with integer rounding. Catalog intensity supports a labeled weighted summary. No invented user votes or universal quality score.
- Store private recipes independently of the flavor diary and include brand, line and name when binding mutable catalog identities. Only the composition is shared. Treat missing data as unavailable.
- The optional public `mixes` field consists of `{id,title,parts}`. A visible composition requires every component to be visible. The v1 release format remains valid without this field.
- Publish the allowlisted static demo from a separate artifact branch on the existing Pages URL for the test bot. Do not copy the checkout or Rails sources.

## Risks / Trade-offs

The actual perceived profile can differ from a weighted view. Cross-device private synchronization is outside scope. An old link may refer to a removed flavor. Reject it explicitly. Test small screens, disabled persistence, offline reuse and prior edition compatibility.

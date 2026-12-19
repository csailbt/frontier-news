# Weak-Signal Radar candidate ledger — review proposal

This is a **candidate triage archive**, not a reviewed findings feed. The daily JSON remains a rolling discovery queue; the existing reviewed pilot and website review writers remain authoritative for publication. Do not merge or deploy this proposal until approved.

## Recovery (18 December 2026)
Replayed all 54 publicly accessible GitHub commits affecting `data/signals-candidates.json`, 26 October–18 December: 685 observations and 476 normalized source URLs. 53 full collections and one partial collection (four verticals failed). December 17: 15 URLs; December 18: 13; two overlap. 463 historic identities are absent from the latest queue; their observations remain archived. 104 identities have multiple observations; 33 have changed automated tier guesses. The GitHub pilot baseline is unchanged.

This public proposal contains only publicly accessible repository data. Owner-only review exports, review metadata and private inbox information are not included. For public deployments, keep any private editorial decisions, internal review records and receipt metadata in an appropriately access-controlled store. Only explicitly public-safe reviewed records should be imported here.

## Data model
`data/signals-ledger.json` is a separate versioned JSON document:
- `runs`: SHA-256 of canonical snapshot JSON, collection timestamp, immutable metadata/health, Git commit pointers and ordered observation references.
- `candidates`: stable `ws-<24 hex>` from SHA-256 of a conservative normalized HTTP(S) source URL. Tracking parameters and fragments are removed; path case, scheme, meaningful query order, and trailing slash preserved. Distinct source URLs remain separate unless explicitly cross-referenced by reviewed record. A single source can cover multiple claims; all observation payloads remain intact.
- `payloads`: content-addressed exact automated observation objects, including original URL, source/date, quantitative claim, comparator, provenance, and guessed tier. Repeat collection does not imply evidence advancement.
- `sourceReviews`: append-only cross-references to public reviewed records, with native status, date, matched URL and limitations. Automated matching does not change a candidate disposition or assessed ladder tier.
- `decisions`: explicit append-only dispositions with reviewer, time, rationale, evidence URL(s), and optional reviewed destination and ladder assessment. Assessed tier and unreviewed guess are separate. Competitive advantage requires operating benefit, comparator, defensibility and limitations.
- `receipts`: optional immutable receipt-to-run links. Use only if the receipt information is intended to be public.

All data is Git-versioned; verify run, payload, index and decision digests before atomic replacement. This is not a tamper-proof database against an actor able to rewrite data and Git history.

## Operations (after approval)
```sh
node --test tests/*.test.mjs
node backend-node/signals-ledger.mjs verify
node backend-node/signals-ledger.mjs sync
```

The proposed daily workflow checks out full Git history and syncs the ledger after the existing collector. The ledger recovers any committed snapshot missed on a previous failure plus the current working snapshot. Total collector failure preserves the previous queue; partial/zero-result successful collections are recorded. A ledger failure emits an Actions warning; the original feed still commits, and the next successful sync recovers the Git snapshot. Daily workflows are serialized; no force-push. If an editor and bot race, reconcile against latest main. Existing schedule, collector, news widget, reviewed pilot and inbox deposit are unchanged.

Backfill from a complete Git clone: `node backend-node/signals-ledger.mjs backfill-git main`. Externally retrieved commits can be imported with `backfill-manifest <manifest.json>`, an ordered array of `{sha,path}` records. Replaying is idempotent; the next sync attaches a commit SHA to a run first ingested before commit.

Authorized editorial workflow, for public-safe records only:
```sh
node backend-node/signals-ledger.mjs reconcile public-review.json
node backend-node/signals-ledger.mjs review decision.json
node backend-node/signals-ledger.mjs receipt run-ID p-N timestamp
```
Review export format: `{provenance,records:[{id,dataset,urls,status,checkedAt,tier,summary,limitations}]}`. Example fictional decision:
```json
{
  "candidate":"ws-<stable id>",
  "disposition":"held-for-clarification",
  "at":"2026-12-18T20:00:00Z",
  "reviewer":"editor",
  "reason":"No measured baseline; request comparable operational data.",
  "evidence":["https://example.com/public-source"],
  "tier":null
}
```
Admitted/revised decisions require destination, reviewedRecordId and assessed tier; already-present may have null tier when native evidence taxonomies differ. Keep sensitive review/receipt records in a private store. No automatic website updates.

## Visualization
Serve the repository root with a static file server and open `widget/signals-ledger-preview.html`. Search, filter, inspect the preserved observations, original sources and any public review cross-references. The visualization is read-only and separate from existing interfaces.

## Tests and rollout
Unit tests and DOM contract smoke test cover replay, history, immutable receipt binding with fictional data, review decision persistence, guess/tier separation, URL matching, collection failure handling, filtering and source links. Local browser binary was unavailable, so pixel/responsive QA remains outstanding. Inbox dry-run is nonmutating. Before merge, refresh main, run sync and tests, check the workflow diff and Pages deployment branch. Merge only after approval. Verify the first scheduled run and existing deposit; revert only the workflow change to stop future ledger writes, preserving the archive.

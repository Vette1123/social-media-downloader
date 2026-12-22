# The search report reads every query, and names the trackers

## What

- `pnpm seo:gsc` asked Google for one page of 1,000 rows. Google sorts by clicks, so past that size the
  rows it drops are the unclicked ones, which are what the report exists to show. It now reads every page
  (`allRows` in `scripts/lib/gsc-rank.mjs`).
- Rank-tracking bots are listed apart (`rankTrackerQueries`): 50+ impressions, 15+ countries, only ever
  on desktop, no click. First run: 1 of them, "pinterest downloader", 976 impressions and no click, which had been the biggest "seen, not clicked" row.
- The flaw was found on Reely the same day, and this repo ran a copy of the same code.

## Mistakes

- The old report already had the line "lists capped at 1000 rows", and with 1,444 queries it applied. A
  warning that the numbers are incomplete is a bug to fix, not a note to print.

## What worked

- The rule for a tracker is one pure function with a test on both sides: it names a tracker, and it never
  names a query that has a click, a phone, or one country only.

## Rules

- A sorted API page is not a sample. Read every page before saying what is missing from a list.
- A report shared between repos is fixed in all of them on the same day.

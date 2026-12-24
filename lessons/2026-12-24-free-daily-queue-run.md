# Everyone gets one batch-queue run a day (2026-12-24)

## What
Owner's call: free visitors run the batch queue once a day, supporters any time.
The bar used to be hidden from anyone who did not already pay, so nobody could
see what supporting gets them.

- `recordFreeRun()` in `proSignals.ts` stores the day under `smd:free-run`, and
  `useCanRunQueue()` is the one rule. Nothing checks it on the server: a run costs
  what the same links cost one at a time.
- The run counts from its **first link that comes through**. A run where every
  link failed is free, and retrying its links belongs to it.
- Three ways in: the bar, "Download them all" in Recent, and a button when
  several links are pasted. Supporters get that last one too.
- Once it is used, each of those places says so and links to /pro.
- Playlist import stays with supporters; the server checks that one.

## Mistakes
- Spending the run nearly trapped the people it failed. "No, something is
  missing" puts the links back in the box after a reload, and by then the run was
  used, so they could not fetch files that never arrived. `missingUrls` lets
  exactly those links go again.
- The bar's "used" line was longer than the line in the static HTML, so it grew
  after load. A reviewer saw it in two screenshots; the layout-shift audit had no
  visitor whose run was spent.
- Adding that visitor (`spent`) gave two green results that proved nothing. First
  the seed stored the date with quotes, so the page ignored it. Then the old bar
  was put back on purpose and the audit still passed: on its reload the script
  usually runs before the first paint. What proved the fix was logging the bar's
  height on an uncached first load with a slow CPU: 58 px before and after.
- The browser test pressed and typed before the page was ready, and looked flaky
  in three different places. It now repeats the action until something answers.
- The open panel offered "free once a day" above "today's free run is used". The
  first fix swapped it for "Paste up to 50 links", which a spent visitor cannot do
  either. `queueHintKey` now has a line for each of the three visitors.
- The home FAQ still called the queue a supporter extra, in five languages, on the
  page whose bar says it is free. When a rule changes, search the copy for the
  feature's name in every language, not only the files the change touches.

## What worked
- Writing the free visitor's whole day as one browser test: told first, run,
  spent, reload, missing files, tomorrow.
- `batch:flow --part free` and `--part supporter` side by side.

## Rules
- Text that depends on storage shares one grid cell with the text it replaces, so
  the box is as tall as the longer one from the first paint.
- A limit is announced before the press that uses it.
- The Arabic /pro search description still says supporters "also get" the queue. It
  is under the /ar search-copy freeze: add "any time" on 2027-01-12.
- Compare from 2027-01-07: `batch_started` with `is_free_run`, then `/pro` visits
  from `nudge_free-run-used`, `nudge_paste-run-used` and `result_card`. If free runs
  are high and those presses are low, the daily run is replacing support instead of
  selling it.

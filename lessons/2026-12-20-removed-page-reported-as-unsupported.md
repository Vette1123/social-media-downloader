# A removed page was reported as an unsupported site

## What
"Videos fail today, they worked yesterday" turned out to be three failed tries in
one session on a site that still resolves. 41 of its pages went through
production: 38 resolved, one answers 410 Gone, two keep the video in another
company's player frame. The 410 page spent about five seconds on relays and then
said the site "may be unsupported", which reads as our breakage. A 410 now ends
the chain with "The site removed this page".

## Mistakes
- Totals came first and looked healthy (107 failures in 24 h against 232 a day
  before), which hid the report. Filtering to `pro = true` found it in one query.
- The failing link itself is not known: a failed resolve records host and shape,
  never the address. The sample shows which page types fail, not which one it was.
- The first test for the 403 counterpart waited on real relay retries and timed
  out; `universalFallback.test.ts` already covers it.

## Rules
- "It broke today" from one person: query that person's events before the totals.
- A site that fails for someone gets a spread of its pages (sitemap, a few dozen,
  paced) through production before any theory about blocking.
- Only a 410 is proof of removal. A 403 or 404 can be a wall against our address
  and still goes to the relay.
- The framed player stays unsupported: its links are bound to the viewer's
  network address and its page carries a captcha.

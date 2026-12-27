# Links that are not posts

## What

Thirty days of failed links on sites we do support, grouped by `shape`, held seven kinds that can never be a
post and were told "no downloadable video was found, the site may be unsupported" or "google.com is temporarily
unavailable". `linkAdvice` now names them before any request: a Facebook page's Reels, Videos or Photos tab and
`profile.php?id=`, a YouTube Mix (`playlist?list=RD…`), search and topic pages (Google, YouTube, X, TikTok,
Facebook), a Google Maps link, TikTok's own file address (`v19-webapp-prime.tiktok.com`), a TikTok sound and an X
broadcast. Seven new sentences, in all five languages.

- The advice reads the link inside a redirect first, so a search or `/url?q=` that carries a real post still resolves.
- Google Images (`/imgres?…&imgurl=`) now hands over the picture itself.

## Mistakes

- Two PostHog queries came back empty and were nearly read as "no real visitors, only bots". They had failed: `last`
  is a reserved word in HogQL, and `tail -n +4` had cut the error line off.
- Earlier passes ranked failures by site and stopped at the first big rows. A site we support showing up as
  `generic` is a gap by definition, and that list was never read on its own.

## What worked

- Checking the time of each failure against the deploy. Two `preview.redd.it` failures from the same day looked
  like a broken fix and were from hours before it.

## Rules

- An empty query result is checked for an error before it means zero.
- To find missing advice, list `resolve_failed` where `platform = 'generic'` and `host` is one of our own platforms.
- Advice refuses a link without trying it, so each new rule ships with the nearest real post beside it in the
  "must leave alone" list.

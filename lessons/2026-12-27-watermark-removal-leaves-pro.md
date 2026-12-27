# Watermark removal is free, and no longer something Pro sells

## What

Every payment provider we could apply to reads the paid offer against its banned list. "Watermarks
come off" was the first perk on `/pro`, so it left `PRO_BENEFITS`, the panel, the nudge under a
finished card and all five languages. The feature stayed: free visitors get the same checkbox,
unticked, for the visit; supporters keep it ticked and remembered. `src/config/support.test.ts`
fails if any language sells it again, and `pnpm watermark:flow --free-on` drives the free path.

## Mistakes

- **The perk was put on the paid page a week before anyone read a provider's banned list.** Two
  providers had already refused the site in August. The policy page comes before the pitch.
- **Perks are addressed by position.** Dropping item 0 shifted every index in `PRO_GROUPS`,
  `PANEL_BENEFIT_INDEXES`, `ALSO` and four locale files. Each had to be recounted by hand.
- **A test call kept the old three-argument form** and one unused import and variable stayed
  behind. The targeted run and lint caught them; neither would have shown in the browser.
- **The plan was to email the providers from Gmail.** The account had been disabled the day before
  and first-contact mail is now banned (`~/.claude/rules/marketing.md`). Read that rule before
  promising a channel, not at the Send button.

## What worked

- Making it free was a smaller change than deleting it: one component used twice, no engine change.
- 2Checkout's list only opens in a real browser. Read on 2026-12-27, it names cyberlockers and
  file sharing, not downloaders.

## Rules

- Nothing paid may touch watermarks, reach or our own credentials.
- Before adding a perk, check it against the banned list of the provider we want.

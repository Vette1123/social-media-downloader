# Two proxy sponsors at once (2026-12-23)

## What
Kasaro joins Byteful on the download cards, paid per order. The `kasaro` entry
in `src/config/offers.ts` is ready and benched (weight 0, `TEMPLATE_KASARO`)
until the partner link exists and the sponsor has approved the preview.
`promo.test.ts` books it next to Byteful and holds that both show on every
download, whatever the seed.

To go live:
1. Put the partner link in `href`, set `weight: 2` and an `until` one month out.
2. Add the README line between `<!-- sponsor:kasaro until=... -->` markers, with
   the same date, and end it with "We may earn a commission."
3. Move both dates on by a month while the sponsor keeps running.

## Mistakes
- A session put Kasaro on hold until Byteful's `until` date because both sell
  proxies. Nobody had agreed to exclusivity, and this repo already said slots
  are unlimited. `until` is only the paid-through date with grace, not a hold on
  the category. The owner had to overrule it.
- The Gmail auto-reply for sponsors still says "One sponsor at a time", three
  weeks after the README stopped saying it, so a sponsor was told the wrong
  thing again and got the correction by email.

## Rules
- Competing sponsors run side by side. Only a written exclusivity deal holds one
  back, and none exists.
- An affiliate card names the commission next to its button (`label`): the
  partner terms ask for the disclosure near the recommendation.

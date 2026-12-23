# Two proxy sponsors at once (2026-12-23)

## What
Kasaro can join Byteful on the download cards. The owner wants a fixed monthly
payment, not a commission. The `kasaro` entry in `src/config/offers.ts` is ready
and benched (weight 0, `TEMPLATE_KASARO`) until the first month is paid and the
sponsor has approved the preview.
`promo.test.ts` books it next to Byteful and holds that both show on every
download, whatever the seed.

To go live:
1. Put the sponsor's link in `href`, set `weight: 2` and an `until` one paid
   month plus 3 days out.
2. Add the README line between `<!-- sponsor:kasaro until=... -->` markers, with
   the same date.
3. Move both dates on by a month at each charge.

## Mistakes
- A session put Kasaro on hold until Byteful's `until` date because both sell
  proxies. Nobody had agreed to exclusivity, and this repo already said slots
  are unlimited. `until` is only the paid-through date with grace, not a hold on
  the category. The owner had to overrule it.
- The session took the sponsor's per-order offer as agreed and sent a preview on
  those terms without asking the owner, who wanted a monthly payment.
- The Gmail auto-reply for sponsors still says "One sponsor at a time", three
  weeks after the README stopped saying it, so a sponsor was told the wrong
  thing again and got the correction by email.

## Rules
- Competing sponsors run side by side. Only a written exclusivity deal holds one
  back, and none exists.
- Sponsors pay a fixed month. Ask the owner before accepting a commission deal.

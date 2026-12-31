# The warning that never ran, and a guard that acts by itself

## What

The day after two scripts spent the daily Worker allowance, the owner asked that it never happen
again. The first fix blocked two exact user agents and mailed a warning. Neither was enough.

- `pnpm cf:quota --guard` now points the firewall's flood rule at the addresses past 2,000 API
  calls in the last day, the busiest 70 of them. On a day on course to run out it also turns away browser names on HTTP/1
  until midnight UTC. `worker-quota.yml` runs it, and `pnpm cf:waf` writes the same rule.
- Replayed on the real calls of 28 to 30 Dec, at the times GitHub really ran Reely's hourly watch,
  30 Dec ends at 71,000 requests instead of 189,000.
- `pnpm inp:flow --only ring` runs in the deploy, beside the layout checks, so the paste box cannot
  lose its focus and error colours unseen again.

## Mistakes

- **I reported the warning as working. It had not run once on its schedule.** Its only run was the
  one I started by hand. Five and a half hours after the push GitHub had still not run a job asked
  for three times an hour, and Reely's hourly one has gaps of up to 10.5 hours.
- **A mail is not a guard.** Read in the morning, it would have arrived after the outage.
- **Blocking by name fixed that flood, not the next one.** The address list was in the same data:
  46,365 calls from one address, against 1,458 for the busiest ordinary caller.
- **The obvious rule would have hurt people.** All but two of 175,000 flood calls were "Chrome" on
  HTTP/1.1, which looked like the perfect signature. Some 7,700 other addresses did the same in
  eight days, at a few calls each, some of them phones. It is only on while a day is running out.
- **The first draft of the guard could be walked past by typing "Googlebot".** The rule that lets
  crawlers through goes by name and skips every rule after it. The review found it, along with a
  strict mode that forgot its own date and one that could outlive a stopped workflow. The rule now
  comes first, spares only crawlers Cloudflare has verified, and each block carries its own end.
- **My first tests read the rule as text.** They passed with all three faults in it. They now run
  the rule on sample requests, and run the whole script against a fake Cloudflare.
- **The guard waited for a number it did not need.** A failed read of the day's count would have
  stopped the block by address too.

## What worked

- Replaying a guard on the stored hourly counts before writing it. That chose the limit, and showed
  that even GitHub's real gaps of 4 to 10 hours are close enough when the run acts.
- Testing both firewall clauses on the live zone on a path nothing serves, then restoring the rule
  and comparing it.

## Rules

- A scheduled check is not live until a run with the event `schedule` is in its history.
- A limit that can stop the product needs something that acts, not something that writes.
- Never print a visitor's address in a workflow log. The repository is public.
- The free plan cannot promise "never": a flood that spends 100,000 between two runs still wins.
  Workers Paid has no daily limit. That is the owner's decision.

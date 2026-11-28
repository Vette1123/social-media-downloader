# The contact address is the owner's inbox

## What

The owner asked whether support@socialdownloader.space reached booogado@gmail.com. It did not.
Email Routing delivered fine (12 forwards in 30 days, SPF/DKIM/DMARC passing; 3 "Address does
not exist" errors with no SPF, which look like spam), but the rule forwarded to a Yahoo inbox.
The owner asked for the direct address, so `siteConfig.supportEmail` is now booogado@gmail.com
in the footer, info pages, account panel and Person JSON-LD. The routed address still
forwards, so old links still arrive. Reely made the same change today (its #266).

## Mistakes

- The config comment still argued for a domain address because of a merchant of record that
  no longer exists. A reason tied to a vendor goes stale with the vendor.
- A Turbopack dev server in a worktree whose `node_modules` is a junction to main's cannot
  resolve `next` ("Could not find the Next.js package"). Verify on production after deploy,
  or run the dev server from main.

## What worked

- The Cloudflare API answered both questions: where mail forwards
  (`/zones/:id/email/routing/rules`) and whether it arrives (GraphQL `emailRoutingAdaptive`).

## Rules

- "Is the email working?" is two facts, the forward target and the delivery log. Check both.

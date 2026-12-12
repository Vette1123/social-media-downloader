# A Google Drive link is not a misrouted wrapper

## What

- #135 from `posthog:watch`: "Misrouted link: google.com drive|/*/*/*/*?usp lands in
  generic", 2 people, 3 failed resolves. The validator was right: Drive has no extractor,
  and `google.com` sits in `UNSUPPORTED_HOSTS`.
- The watcher was wrong. `google.com` is in its `SUPPORTED_HOSTS` only because
  `unwrapRedirect` peels the Google result wrapper (`www.google.com/url?q=`). The events
  log host `google.com` and put the subdomain at the front of the shape, so Drive, Docs and
  Photos failures all read as "a supported host routed to generic".
- `isSupportedHost` now takes the shape. For a wrapper-only host (`google.com`), only the
  bare or `www` subdomain counts as supported. A Google product subdomain that reaches
  generic is now an ordinary unsupported failure and files no issue.
- Pinned in `posthog-watch-rules.test.mjs`: Drive raises no misroute (red before), and the
  `|/url?q` wrapper still does. 2143/2143 green.

## Mistakes

- When the wrappers were added to `SUPPORTED_HOSTS`, "host" was read as the whole link.
  It is the registrable domain, and the subdomain lives in the shape, so one entry quietly
  covered every Google product.

## Rules

- A host listed in the watcher because we peel it as a wrapper is supported only on the
  subdomain the wrapper uses. Check the shape's subdomain before calling a failure a misroute.

# The stranger's video under the photo

## What
RedNote (Xiaohongshu) and ShareChat links now give the right files, and each site has a page in five languages.
Three days of Worker logs held 27 RedNote events and 31 ShareChat files, on a site that never said either name.

- **ShareChat photo posts** came back as a video by somebody else: the scraper took the first MP4 in the page, and the
  page lists suggested posts under the photo. 2 of 2 photo posts were wrong. The post's own JSON-LD names the right file.
- **RedNote photo posts** came back as one still, called a video. The scraper cuts a page at about 393 KB, before the note.
- `lite.tiktok.com/t/<code>` opens like the same code on `www`.
- A Threads share code that lands on `/?error` says the post is gone (#173). A pasted `v.redd.it` address says it is
  a file and asks for the post's link (#160). Later that day it gave the video instead:
  [the address that names no post](2027-01-02-the-address-that-names-no-post.md).

Seen the same day: 101 of 105 pages indexed, clicks per day 86 (7 Dec) to 411 (28 Dec), 0 open PostHog errors.

## Mistakes
- The first RedNote reader told people a live post was deleted. Our relay asks as a desktop, and RedNote calls a
  phone-only note missing there. 2 of 12 live notes were like that, and every test passed, because the tests were
  cut from notes that open everywhere. Found by asking for the same 12 notes both ways.
- Two hours went to teaching the relay to ask as a phone. The code was ready and could not ship: this network
  cannot reach `edge.netlify.com`, which the Netlify bundler downloads from, and the CLI hangs there with no error.
  One `curl` to that host first would have said so. Thrown away.
- The ShareChat check looked at status 200 and a file that plays, and called the live site fine for all three links. Only
  the post's own data showed the file belonged to another post. "A video came back" is not "the right video".
- The ShareChat "not found" line first said "private", and the error labels filed a deleted post as a private one.
- The Threads fix widened what counts as a dead code and left the control link on the old rule. With the control post
  deleted, every live share link would have read as deleted. The self-review caught it: both sides now use one test.
- Adding "may be deleted" to the ShareChat profile message sent it to the "Post unavailable" banner, which drops the
  advice. The banner is picked by words in the message: read the banner, not the message.
- Taking each fix out in turn showed one of 13 had no test that noticed (never scraping a ShareChat page).
- The RedNote link that the app copies starts with `http://`. The relay refuses it. All the test links were `https://`.

## What worked
- Reading what the page says about itself (JSON-LD, its state object) before reading what is in it.
- Running the real resolver in a scratch `wrangler dev --remote` worker: RedNote answers a Cloudflare address
  differently from this PC, and only that run showed the login wall.
- Google's suggestions for the words of each page. For RedNote they are "without watermark" and "xhslink"; for
  ShareChat "by link", "status" and "photo". In Arabic «ريد نوت» is Xiaomi's phone, so the page keeps the Latin name.

## Rules
- A page that lists other posts is never scraped for its first video. Match the file to the post, or say nothing.
- "Deleted" needs the view that would show the post if it were there. Otherwise say we were not shown it.
- Test a new site with a photo post, a video, a deleted post, a profile, and the exact text its Share button copies.
- Before changing something that deploys through a tool, check that this PC can reach every host the tool needs.
- Still open: RedNote notes that open on a phone only. About half fail with "try again". The relay needs `as=phone`
  (ask with a phone's user agent), deployed from a network that reaches `edge.netlify.com`.
- Re-check 2027-01-23: impressions and saves on the two pages.

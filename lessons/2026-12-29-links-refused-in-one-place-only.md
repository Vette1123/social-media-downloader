# A link refused in one place was still sent from another

## What
Four groups of links failed with the wrong answer, or a slow one, in the 14 days to 2026-12-29.
- **Queue (#164):** the paste box refuses a profile, a playlist or a map with no request. The batch queue never asked and
  ran the whole chain. `resolve` asks `linkAdvice` now, so every caller gets the same answer.
- **Google wrapper (#73):** `google.com/url?url=<shared text>` is unwrapped when the link in the text has no scheme. With
  no link in it, the visitor is told so.
- **Telegram:** its page says which case it is, "Media is too big" or only "Please open Telegram". We gave both as a guess.
  A private `t.me/c/…` link and a Google Drive link are named before any request.
- **A video copied from inside a playlist** (`watch?v=…&list=PL…`) was refused as "a whole playlist". It resolves now.

## Mistakes
- `linkAdvice` was added to the paste box in one component (27 Dec, again) while two other callers reached the resolver.
  The "not a URL" check already sat in `resolve`, with a comment saying why. It was the place to copy.
- `detectImportSource` answers "can the queue expand this?". It was read as "is this not a post?". A watch link inside a
  playlist is yes to the first and no to the second. A test for the Mix version of the same link passed the whole time.
- The first version put the Google check before the Maps one, so `google.com/maps?q=cairo` lost its own message.

## What worked
- Asking what the change would newly refuse, before shipping it: that found the playlist bug, which was already live.
- Reading the page Telegram serves. The reason was printed on it.

## Rules
- A refusal lives in the function every caller goes through, never in the form.
- A new refusal gets a "still resolves" case for each neighbouring shape: with a list, without one, short link.
- When a site prints its reason, match that text. Never list two guesses joined by "or".

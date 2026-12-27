# The MP3 button saved the whole video under an audio name

2026-12-27, found while proving the Douyin MP3 save on the live page.

## What

- A site that has one MP4 for both buttons (Douyin here; the code path is the same for every such source) got that MP4
  back from the audio button, renamed `.m4a`. The Douyin clip was 4.1 MB with a 1080p H.264 track; its sound is 141 KB.
- `soundOf` (`src/lib/mediaFetch.ts`) takes the picture out in the page, with the muxer that already rebuilds HLS clips.
  Nothing is re-encoded, 30 to 100 ms on real files. Checked live on Douyin, Instagram, Facebook and Telegram.
- The batch ZIP fetched its tracks with a plain `fetch`: whole videos again, and for a Public app link the text of the playlist
  saved as `.mp3` and marked as done. `fetchPart` is now the one door for the ZIP and for the iPhone hold.
- A save handed to the browser's download manager never passes through the page, so `/api/audio?…&dl=` takes the picture out
  itself: `soundStream` (`src/lib/mp4Sound.ts`) rewrites the index at the front of the MP4 to the sound track alone and lets only
  those byte ranges through. Same packets as `ffmpeg -c copy` on 12 of 12 whole files; 4.1 MB leaves as 142 KB.
  A file with its index last still goes out as it came, named `.m4a`.
- A relay's MP4 (Cobalt, seen on Dailymotion) is fragmented and has no content type. Each fragment's index is rewritten as it
  passes, and the bytes decide what the file is, not its type.

## Mistakes

- The HLS work this morning wrote "`soundOnly` asks a playlist for its audio track alone; a file is what it is", so the gap was
  seen and written down as normal instead of being asked about.
- The September fix made the extension match the container and stopped there. `.m4a` was a legal name for the bytes, and still
  not what the button offers.
- The first push fixed the single save and one of two batch paths, and its message said "the batch queue". `fetchParts` and
  `partsOf` were two copies of one list, and only the copy in the component was read. The live batch run showed a 7 MB ZIP.
- "A Worker has no CPU for a remux" was written here, in the code and in two reports without a measurement. Nothing is remuxed:
  copying the sound's byte ranges out of a stream is an index read and some slicing.
- Fragmented files were left out as "add when seen", and the first deploy went out before one live save per platform was run.
  Dailymotion, the second biggest source of these saves, was exactly that file: 20 MB, `h264`, named `.mp3`.
- The first draft of `soundStream` looped forever on a file whose second box states size 0. Found by reading it for "what if this
  number is 0", and the test run hung on it before the fix.
- Every earlier MP3 proof checked that the file saved and opened. None listed its tracks.

## What worked

- `ffprobe -show_entries stream=codec_name` on each file saved from the live page. One word, `h264`, was the whole finding.
- A 2.7 KB real clip inside the test, through the real muxer. The mocked muxer in `hlsClip.test.ts` could not have failed here.

## Rules

- "The platform can't" is a claim to test before it is written down as a limit.
- Parsing bytes from a stranger: every loop that steps by a size from the file needs a test with that size at 0 and at the maximum.
- Before calling a save fixed, run every way out of the page: single, batch ZIP, iPhone hold, browser hand-off.
- A save is proven by the tracks in the file, not by its name or by a player opening it.
- A file the muxer cannot read is saved as it came. Losing the picture is an improvement; losing the download is not.

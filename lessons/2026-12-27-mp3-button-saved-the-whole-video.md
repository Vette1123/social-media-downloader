# The MP3 button saved the whole video under an audio name

2026-12-27, found while proving the Douyin MP3 save on the live page.

## What

- A site that has one MP4 for both buttons (Douyin here; the code path is the same for every such source) got that MP4
  back from the audio button, renamed `.m4a`. The Douyin clip was 4.1 MB with a 1080p H.264 track; its sound is 141 KB.
- `soundOf` (`src/lib/mediaFetch.ts`) takes the picture out in the page, with the muxer that already rebuilds HLS clips.
  Nothing is re-encoded, 30 to 100 ms on real files. The single save and the batch queue both go through it.
- A save handed to the browser's download manager never passes through the page. The proxy now names that file `.m4a`
  with `audio/mp4` when the source says it is an MP4. It still holds the picture: a Worker has no CPU for a remux.

## Mistakes

- The HLS work this morning wrote "`soundOnly` asks a playlist for its audio track alone; a file is what it is", so the gap was
  seen and written down as normal instead of being asked about.
- The September fix made the extension match the container and stopped there. `.m4a` was a legal name for the bytes, and still
  not what the button offers.
- Every earlier MP3 proof checked that the file saved and opened. None listed its tracks.

## What worked

- `ffprobe -show_entries stream=codec_name` on each file saved from the live page. One word, `h264`, was the whole finding.
- A 2.7 KB real clip inside the test, through the real muxer. The mocked muxer in `hlsClip.test.ts` could not have failed here.

## Rules

- A save is proven by the tracks in the file, not by its name or by a player opening it.
- A file the muxer cannot read is saved as it came. Losing the picture is an improvement; losing the download is not.

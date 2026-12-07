# Promo engine: a real website in, a narrated motion-design video out

Code: `artifacts/api-server/src/promo/` · Tests: `artifacts/api-server/test/promo-engine.test.ts` · Added 7 Dec 2026.

## What it is

The owner made the Lucerne Boutique film by hand in a chat: real screenshots of the real site, a virtual camera
moving over them, highlight rings, captions, one narrator, original music. This module does the same thing
automatically for any public website.

It is a second way to make a video, next to the generative one (`lib/video-render.ts`, Gemini Omni clips):

| | Generative video (today) | Promo engine (new) |
| --- | --- | --- |
| Picture | Invented by a video model | Real captures of the customer's own site |
| AI cost | Paid per second of video (`OMNI_COST_PER_SECOND_USD`) | One text call for the script and one voice call. No video model |
| Other cost | Almost none | Server CPU: about 3 minutes of a 2-CPU machine per 45 s video per format |
| Truthfulness | Can show a product that does not exist | Shows only what is on the site |
| Best for | Lifestyle and product ads | Website, store, app and feature walkthroughs |

Because no video model is involved, the AI cost of a video is a few cents (see the text and voice rows of
`UNIT_ECONOMICS.md`). That is what makes the first video free after sign-up affordable.

**No browser extension and nothing on the visitor's computer.** The server opens the site in its own headless
Chromium (the same Playwright the page reader already uses). A browser extension or a login is only needed for pages
behind a sign-in, which this version does not capture.

## How a video is made

`makePromo()` in `index.ts` runs these steps. Each writes its result into the job folder, so a stopped job resumes at
the last finished scene, and changing voice or music never re-renders a picture.

1. **Capture** (`capture.ts`): first screen, whole page top to bottom, a phone-sized version, up to `maxPages` pages
   reached from the navigation, the logo exactly as the header shows it, the brand's colors and fonts, and the
   position of every heading, button, card, price and form (`boxes`). Every request goes through the `guard`
   callback: pass `validateUrl` from `lib/ssrf.ts`.
2. **Palette** (`palette.ts`): the site's two strongest colors become four backgrounds ("worlds"), two light and two
   dark, plus one highlight color. Every scene uses one of the four, and neighbours never share one.
3. **Script** (`director.ts`): `planPrompt(site)` asks the writer model for a small JSON plan: the words, and for each
   clause the id of the element it talks about. The writer never writes coordinates. `parsePlan` keeps only what is
   usable, and `defaultPlan` builds a plan from the page headings when there is no writer.
4. **Direction** (`director.ts`): `direct()` turns the plan into scenes (intro, one tour per page, phone, outro):
   camera moves, rings, cursor and captions, all cued on narration clauses such as `T(2)+0.3`.
5. **Voice and timing** (`audio.ts`, `beats.ts`): one take per scene. The pauses in the recording are found with
   `silencedetect`, and `pickBeats` chooses which pauses are the clause boundaries. Visuals follow the real voice.
   With no narrator the video is a silent preview with subtitles, timed from the word count.
6. **Render** (`scene-page.ts`, `render.ts`): each scene is one HTML page where every frame is a pure function of
   time (`window.seek(t)`, no CSS animations or timers). Headless Chromium photographs 30 frames a second into
   ffmpeg. Files are written under a temporary name and renamed only when complete and of the right length.
7. **Sound** (`audio.ts`): original music generated from sine waves and noise (nothing to license), the voice placed
   at exact sample positions, the music ducked under the voice, loudness about -16 LUFS, length equal to the picture.
8. **Join**: scene files are joined and muxed once per format (16:9 and 9:16 share the same sound).

## Try it without the web app

```bash
cd artifacts/api-server
npx esbuild src/promo/cli.ts --bundle --platform=node --format=esm --external:playwright --outfile=/tmp/promo-cli.mjs
node /tmp/promo-cli.mjs https://example.com /tmp/promo-job --ratios 16:9,9:16 --pages 3
node /tmp/promo-cli.mjs https://example.com /tmp/promo-job --stills        # three frames per scene, in seconds
node /tmp/promo-cli.mjs https://example.com /tmp/promo-job --plan plan.json # a plan a person edited
```

With no writer and no narrator connected the CLI makes the silent preview. Run it from a folder where `playwright`
resolves (copy the bundle into `artifacts/api-server`, or run it with that folder as the working directory).

## How Linklest uses it (wired 8 Dec 2026)

A storyboard card about a link (`sourceUrl` set) is filmed by this engine. A video with no link still goes to the
generative pipeline, because there is no site to film.

1. **Tool** (`linklest/tools.ts`): `build_storyboard` prices a link storyboard at `pricing.siteVideo`, and the tool
   text tells the model the video shows the real page. `estimate_cost` has a `link_video` kind.
2. **Create** (`routes/linklest-render.ts`, `POST /chat/render`): the card is claimed, the price is charged once
   (ledger kind `site_video`, one row per card; admins are not charged), and the job is queued.
3. **Job** (`linklest/site-video.ts`): one render at a time. `write` is one Gemini text call (the Fast model, JSON),
   `speak` is the same voice model as voiceovers with one retry, `guard` is `validateUrl`. The card's bar moves
   through the four stages it already had. The MP4 is saved with the chat's files and a video card is added.
4. **No video, no charge**: any failure (the page does not open, a bot check, the voice fails, a 14 minute limit)
   refunds exactly what the card was charged and marks it failed. A voiceover that was promised is never delivered
   silent: the job stops before rendering.
5. **Restart**: a render lost to a server restart is started again when the page next asks for its status, without
   a second charge. After the second lost run it fails and is refunded.
6. **Length**: 8 and 15 seconds show one page with a brief opening and closing, 30 seconds shows two pages. The
   video lasts as long as its narration, so the real length is close to the one asked for, not exact.
7. **Fonts** travel inside the code (`promo/fonts.ts`), so the server needs nothing installed.
8. **Price** (`linklest/pricing.ts`): `siteVideo`, 250 credits by default, the same as a new account's starter
   credits, so the first video is free after sign-up. The owner changes it in /admin.

Not done yet: a free preview for visitors without an account (`stillsOnly`), a place in the queue shown on the card,
and measuring the processor time of a render on the production server.

## Known limits of this version

- Public pages only. No sign-in, no admin area, no cart with items in it.
- The camera moves over still captures. Hover states, drawers and menus are not opened yet.
- Vertical tours zoom into the desktop page. Using the phone capture for 9:16 tours will frame better.
- Cookie banners are captured if the site shows them.
- Narration follows the storyboard's language. The built-in fonts cover Latin text; other scripts use the server's fonts.
- Reading a customer's code repository to find features and to render their email and message templates is not built.
  When it is: read-only, never run the customer's code, delete it when the job ends.

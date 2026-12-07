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

Because no video model is involved, the AI cost of a 45-second video is a few cents (see the text and voice rows of
`UNIT_ECONOMICS.md`). That is what makes a free preview affordable (see "Wiring", step 6).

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

## Wiring it into Linklest (not done yet)

The engine is not called by the app yet. It was built and tested in a workspace that could not install the
project's packages, so the full `pnpm build`, `pnpm test` and the end-to-end suite could not be run there, and
nothing that the live site depends on was touched. The steps, in order:

1. **Tool** (`linklest/tools.ts`): add `plan_promo` next to `build_storyboard`. The model calls it when someone asks
   for a video *of* a website, store or app ("make a video that shows my site"). It returns a draft promo card with
   the address, the formats and the fixed credit price.
2. **Card** (`linklest/cards.ts`, `Cards.tsx`): a `promo` card with states draft, rendering (stage and percent from
   `onProgress`), done (player, download per format, subtitles file) and failed.
3. **Route** (`routes/linklest-render.ts`): `POST /chat/promo`, same pattern as `/chat/render`: the click comes from
   the page, `claimDraftCard`, `chargeCredits`, run the job, upload the MP4 files with `uploadBufferToR2`,
   `updateCard`, and `refundCredits` on any failure.
4. **Adapters**: `write` is one Gemini text call (the Fast model is enough; ask for JSON). `speak` wraps
   `synthesizeVoiceover` from `lib/voiceover.ts` and returns the file path. `guard` is `validateUrl`.
5. **Queue**: one render at a time per two CPUs. Rendering is CPU work on the VPS, so a second job waits and the card
   shows its place in line. Reuse the pattern of `lib/provider-queue.ts`.
6. **Free preview**: `stillsOnly: true` gives three real frames per scene of the visitor's own site in about fifteen
   seconds, with no AI call when `write` is left out. Show that strip to guests before any paywall, then offer the
   narrated video. This answers "nobody can see a result before paying" at almost no cost.
7. **Price** (`linklest/pricing.ts`): add `promoVideo`. The AI cost is a few cents, so the 2× rule allows a price far
   below a generative video. Count CPU time too: measure it on the VPS and record both in `UNIT_ECONOMICS.md`.
8. **Fonts on the server**: install Inter (with Inter Display) and Crimson Text for the render worker and run
   `fc-cache`. Without them the page falls back to system fonts and the video loses its look.
9. **Tests**: add the route to the money tests (charge, refund on failure, guests cannot start a render) and one
   end-to-end case with the mocked API.

## Known limits of this version

- Public pages only. No sign-in, no admin area, no cart with items in it.
- The camera moves over still captures. Hover states, drawers and menus are not opened yet.
- Vertical tours zoom into the desktop page. Using the phone capture for 9:16 tours will frame better.
- Cookie banners are captured if the site shows them.
- Narration is English. Site content in other languages is shown as it is.
- Reading a customer's code repository to find features and to render their email and message templates is not built.
  When it is: read-only, never run the customer's code, delete it when the job ends.

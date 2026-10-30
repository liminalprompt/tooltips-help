# Reel script: "Ten minutes, one shop" (vertical, 9:16, 55 seconds)

A screen-recording-led reel showing one owner going from a bare website to published tooltips, glossary, help center, and llms.txt. Fictional business throughout. No stock footage of people pointing at laptops.

## Fictional business

**Marrow Lane Ceramics**, a two-person pottery studio that sells online. Owner: **Dee**. The site uses studio words customers trip on: *seconds*, *restock notice*, *fulfillment window*, *bisque*, *store credit*. (These match the demo deck in `examples/demo`, so the recording can be made from real UI.)

## Format notes

- 1080×1920. UI recordings captured at a narrow desktop width, then cropped to the card or control in focus. Phone-sized UI shots use the real mobile layout.
- Captions burned in. Most people watch muted.
- One sans typeface, white on a dark scrim or dark on the Polaris light gray. No gradients, no emoji, no music drop on the reveal.
- Voiceover is dry and short. Every sentence is something the product actually does.
- Transitions: hard cuts and a few quick pans. No whooshes.

## Shots

| # | Time | Visual | On-screen text | Voiceover |
|---|---|---|---|---|
| 1 | 0:00–0:04 | Dee's product page, static. A customer's cursor hovers "seconds" and nothing happens. Cursor hesitates, scrolls away. | *People leave when they don't know a word.* | Someone just left because they didn't know what "seconds" means. |
| 2 | 0:04–0:08 | Cut to the admin Setup tab. Dee pastes the site address, clicks Save. Step 1 turns green. | *Step 1: your site address* | Paste the address. |
| 3 | 0:08–0:14 | Click Crawl. Progress bar fills, "48 pages read." Click Generate. Progress text ticks through "Reading your pages… Writing questions… Finding words to define… Framings written for 60 of 60." | *Step 2: it reads your site* | It reads the site and writes a first draft of every definition and FAQ. Runs in your own Cloudflare account. |
| 4 | 0:14–0:17 | Hard cut to the Review deck. First card: **Fulfillment window**, "Strong pick · on 5 pages," the real sentence from the shipping page with the term highlighted. | *Step 3: review, one card at a time* | Then you check its work. |
| 5 | 0:17–0:26 | Fast sequence, one card per beat, about 1.5 s each. Keep (right arrow), Keep, Skip on "Carbon-neutral shipping" (it's already explained on the About page, the detail panel says so), Keep. On "Store credit," Dee clicks the definition, fixes "30 days" to "45 days," clicks away. Progress text: "5 of 60 reviewed · 4 kept." | *Keep · Skip · Fix* | Keep it, skip it, or fix the wording. Arrow keys. Your words, not the model's. |
| 6 | 0:26–0:30 | The stop card: "38 words kept. 22 weaker picks left." Dee clicks "Finish, skip the rest." | *You can stop early.* | You don't have to do all of them. |
| 7 | 0:30–0:34 | Setup tab, Publish button. Click. Status: "Published 38 words, 41 questions, 52 pages." The script tag appears. | *Step 4: publish* | One click. Tooltips, glossary pages, help center, search. |
| 8 | 0:34–0:41 | Back to the product page from shot 1. Hover "seconds." Tooltip: *Items with small cosmetic flaws sold at a reduced price.* with the term name as a link at the top. Click it, land on the glossary page in the shop's own font and colors. | *Same site. Now it explains itself.* | Same page. Now it explains itself, in the shop's own style. |
| 9 | 0:41–0:47 | Help center. Type "do seconds ship fast" in the search. Instant results, then "Best match" rises to the top: the Seconds entry plus the fulfillment-window FAQ. | *Search that only answers from what you approved* | Search only answers from what you approved. Nothing made up. |
| 10 | 0:47–0:52 | Setup step 4. The `llms.txt` link, then a plain-text view of the file scrolling for a second. | *Assistants can read it too.* | And every AI assistant your customers already use can read the same answers. |
| 11 | 0:52–0:55 | Dark end card. Wordmark `tooltips.help`. Below it, small: *Your Cloudflare account. No extra service. Open source.* | | tooltips dot help. |

## Caption track (for the muted viewer)

Same lines as the on-screen text column, in order. Keep each under 40 characters.

## Things not to do in the edit

- No fake metrics ("conversion up 40%"). Nothing in this product measures that.
- No implying the model writes final copy. The review step is the point.
- Don't show a chat bubble. There isn't one.
- Don't speed up the generate step so much it looks instant. It takes a few minutes; a 6-second compression is fine, a 1-second one is a lie.
- The business is fictional. Don't use a real shop's pages for the "before" shot.

## Assets needed

- Demo deck recording: `cd examples/demo && node ../../packages/cli/dist/bin.js review`, with the term list extended to about 60 cards so the progress numbers read as a real site.
- A fake product page for Marrow Lane Ceramics with the five terms in body copy, and the tooltip script loaded from a local Worker (`wrangler dev`) that has the demo deck published.
- The generated glossary page and help center from the same publish, with `custom.css` set to the studio's font and an earthy accent color.

## Alternate cut, 20 seconds

Shots 1, 4, one keep and one skip from 5, 8, 11. Voiceover: "Someone left because they didn't know a word. Review the words. Keep, skip, fix. Now the site explains itself. tooltips dot help."

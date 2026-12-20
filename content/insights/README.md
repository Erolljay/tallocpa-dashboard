# Insights posts: The Bit and Credit

Each file in this folder is one post on tallocpa.com/insights. The file name is the web
address: `new-ewt-rates-explained.md` becomes `/insights/new-ewt-rates-explained`. Use
lowercase words joined by hyphens. This README and files that start with `_` are not posts.
Until the first post is added, /insights shows "First posts coming soon."

## Add a post

1. Copy `_template.md` to a new file name, e.g. `rr-1-2027-ewt-rates.md`.
2. Fill in the frontmatter (the block between the `---` lines) and write the post below it.
3. Add the picture and the issuance PDF, if any (see below).
4. Open a pull request. The preview link shows the post; nothing goes live until Jay merges.

```
---
title: Plain title, the way you would say it to a client
date: 2027-01-05
summary: One or two sentences for the list page and search results (155 characters or less reads best).
tags: [BIR, Payroll]
source: Name of where the update came from, e.g. DMD weekly tax update
sourceUrl: https://link-to-the-source-if-public
issuances:
  - RR No. 00-2027, short title as the BIR wrote it
image: /insights/images/rr-1-2027-ewt-rates.jpg
imageAlt: What the picture shows, in a few words
issuancePdf: /insights/issuances/rr-1-2027.pdf
officialUrl: https://link-to-the-issuance-on-the-agency-website
fullTextTitle: Full text of RR No. 00-2027
draft: false
---
```

- `title`, `date`, `summary` and at least one tag are required. Everything else is optional. The build fails if a required field is missing, or if a picture or PDF named here is not in the repository, so a mistake shows on the pull request, not on the site.
- `tags` make the topic pages visitors browse by. Reuse the same spelling each time: BIR, SEC, Payroll, Employees, SSS, PhilHealth, Pag-IBIG, DOLE, Firm news.
- `source` and `sourceUrl` credit where the update came from. Always credit it.
- `issuances` lists the original issuance (RR, RMC, RMO, ruling, SEC MC, and so on), exactly as numbered. Never guess a number. If you are not sure, leave it out and ask Jay.
- `draft: true` shows the post on preview links only, never on tallocpa.com.
- `sample: true` marks a placeholder post and keeps it out of search engines.

The body uses simple Markdown: `## Heading`, `### Smaller heading`, paragraphs, `- ` lists,
`1. ` lists, `> ` quotes, `**bold**`, `*italic*` and `[links](https://...)`. HTML is not rendered.

## Attach the issuance

Like the Puhol page on Facebook, a post can carry the issuance itself under Jay's explanation,
in a box headed "The issuance" (or `fullTextTitle`). Use any of these:

- **The PDF:** save it as `public/insights/issuances/<name>.pdf` (lowercase, hyphens), and set `issuancePdf: /insights/issuances/<name>.pdf`. The page shows a "Download the PDF" button and, on computers, the PDF itself. Use the agency's own PDF, unchanged.
- **The official link:** `officialUrl:` the issuance's page on the BIR, SEC or other agency website. The page shows an "Official source" button. Add it whenever the agency has one.
- **The full text:** after Jay's part of the post, put this line on its own, then paste the issuance's text below it in Markdown:

  ```
  <!-- full text -->
  ```

  Everything below that line shows in the box, under `fullTextTitle` (for example "Full text of RR No. 1-2027"). Copy the text exactly as issued; this is the one place where the original wording belongs.

  A note for the editor goes between `<!--` and `-->`; it never shows on the page. A box
  that holds only such a note, with no PDF or official link, is not shown at all.

## Pictures

Every post gets a picture at the top of the post, as its thumbnail on the list, and as its
link preview on Facebook and Messenger.

- **No picture of its own:** the site makes one: The Bit and Credit's branded card with the post's title and topics. Nothing to do.
- **Its own picture:** save it as `public/insights/images/<name>.jpg` (or `.png`, `.webp`), set `image: /insights/images/<name>.jpg` and write `imageAlt`, a few words on what it shows.

Pictures made by hand follow the branded card's style, so the list looks like one set:

- **Size:** exactly 1200 x 630 pixels (Facebook's link preview size), under 300 KB. Keep words at least 60 pixels from every edge; Facebook crops a little on phones.
- **Colours:** background brand navy, a diagonal from #020f3d (top left) to #041a63; accent blue #0053fb and sky #1195f7 for a thin edge or a highlight; text white #ffffff, with pale blue #c0d4ff for small lines. A photo is fine under a navy overlay at about 70%.
- **Type:** Montserrat. Bold for the title (at most about 8 words, 2 to 3 lines), SemiBold for small lines. No other fonts, no outlines or shadows on text.
- **Layout:** the Tallo CPA mark and name top left, "The Bit and Credit" in a rounded outline pill top right, the topic in small capitals above the title, the title left-aligned in the middle, "tallocpa.com/insights" bottom right.
- **Leave out:** client names or figures, government seals and agency logos (BIR, SEC and others), watermarked stock photos, and emoji.

## How the posts should sound

Posts are Jay's own take for Tallo CPA's clients, mostly business owners in Iloilo. They
should read like a CPA explaining something across the table, not like a press release or
a machine. Rewrite the source fully in our words. Never copy its wording (the issuance's
full text, attached as above, is the only exception).

- Write as Tallo CPA, in the first person: "we", "our clients", "we suggest".
- Plain, conversational English. Say what changed, who it affects and what to do, in that order.
- Mix short and long sentences. A two-word sentence is fine now and then.
- Use the words clients use: "your monthly withholding return", not "the subject compliance requirement".
- Give dates, amounts and form numbers exactly as the issuance has them.
- No em-dashes. Use a full stop, a comma or "and" instead.
- No filler or stock phrases: "in today's fast-paced world", "it's important to note", "navigate the landscape", "delve", "leverage", "game-changer", "in conclusion", "we hope this helps".
- No hype, no exclamation marks, no emoji.
- Don't open with a question or a dictionary definition. Open with the change.
- End with the one thing the reader should do, not a summary of what they just read.
- Keep it short. Most updates fit in 300 to 600 words.
- Every post page already closes with "General information, not advice for your particular case." You don't need to write that line yourself.

When Claude drafts a post, it uses Jay's my-writing-style skill as the voice guide, then checks the draft against this list.

Read the draft out loud before you send it. If a sentence sounds like something nobody
would say to a client, cut it or say it plainer.

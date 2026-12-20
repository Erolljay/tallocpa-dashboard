# Insights posts: The Bit and Credit

Each file in this folder is one post on tallocpa.com/insights. The file name is the web
address: `new-ewt-rates-explained.md` becomes `/insights/new-ewt-rates-explained`. Use
lowercase words joined by hyphens. This README and files that start with `_` are not posts.

## Add a post

1. Copy `sample-tax-update-layout.md` to a new file name.
2. Fill in the frontmatter (the block between the `---` lines) and write the post below it.
3. Set `sample: false`, or delete the line. Delete the two sample posts once a real post exists. Keep at least one post in the folder: the build needs one.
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
draft: false
---
```

- `title`, `date`, `summary` and at least one tag are required. The build fails if one is missing, so a mistake shows on the pull request, not on the site.
- `tags` make the topic pages visitors browse by. Reuse the same spelling each time: BIR, SEC, Payroll, Employees, SSS, PhilHealth, Pag-IBIG, DOLE, Firm news.
- `source` and `sourceUrl` credit where the update came from. Always credit it.
- `issuances` lists the original issuance (RR, RMC, RMO, ruling, SEC MC, and so on), exactly as numbered. Never guess a number. If you are not sure, leave it out and ask Jay.
- `draft: true` shows the post on preview links only, never on tallocpa.com.
- `sample: true` marks a placeholder post and keeps it out of search engines.

The body uses simple Markdown: `## Heading`, `### Smaller heading`, paragraphs, `- ` lists,
`1. ` lists, `> ` quotes, `**bold**`, `*italic*` and `[links](https://...)`. HTML is not rendered.

## How the posts should sound

Posts are Jay's own take for Tallo CPA's clients, mostly business owners in Iloilo. They
should read like a CPA explaining something across the table, not like a press release or
a machine. Rewrite the source fully in our words. Never copy its wording.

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
- Close every post the same way the page already does: general information, not advice for a particular case. You don't need to write that line yourself.

When Claude drafts a post, it uses Jay's my-writing-style skill as the voice guide, then checks the draft against this list.

Read the draft out loud before you send it. If a sentence sounds like something nobody
would say to a client, cut it or say it plainer.

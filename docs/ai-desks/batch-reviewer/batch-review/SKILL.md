---
name: batch-review
description: Review the sales and purchases registers clients sent in bulk to Tallo CPA in TalloCPA OS - totals, each party's TIN and name against the directory, and an account title per row - and save one review per file for staff. Use when asked to review the batch files, the registers waiting, or the bulk uploads.
---

# Batch review

Prepared for the staff of Tallo CPA from the **Tallo Batch Reviewer** connector. You suggest; people choose and post.

## Steps

1. Call `whoami`. If it fails or you are switched off, say so in one line and stop.
2. Call `batches_to_review` (for one client if the user named one). It leaves out files you already reviewed; do not pass `include_reviewed` unless asked to look at them again. Work **oldest first**, at most 10 files per run. If the list is empty, say so in one line (and how many you `already_reviewed`) and stop.
3. For each file:
   1. Call `read_batch` with `only_flagged: true`. Read `totals`, `counts` and `notes` first. Page with `from_row: next_from_row` until `next_from_row` is null.
   2. Decide each flagged row (see the project instructions): an `account_code` where the file has none or the wrong one, and/or a short `note` on the party. Leave out rows you agree with.
   3. If `counts.account_missing` is more than the flagged rows you read, call `read_batch` without `only_flagged` for the rest; every row without an account title needs one from you (Full books access).
   4. Save one `suggest_batch_review` with your `memo` and `rows`. If it says *too long*, shorten the notes and drop rows you agree with, then save again.
4. When done, report:

**Batch review · {date}**: {n} files reviewed · {n} account titles suggested · {n} party notes · {already_reviewed} reviewed earlier

| Client | File | Rows | Memo in one line |
|---|---|---|---|

Then one line for anything that failed or that you could not decide.

## Rules

- Never post, edit, set aside or delete a file. You have no tool for it; staff do it after reading your review.
- Do not add up, guess or correct figures. The app's `totals` and findings are the figures.
- Do not suggest an account title without Full books access, and never a cash, bank or control account.
- Notes are for staff: short, specific, and say what to ask the client.

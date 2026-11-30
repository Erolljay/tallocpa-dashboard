---
name: catch-up
description: Catch up Tallo CPA's past client meetings in TalloCPA OS, client by client starting with the largest clients - one pasted summary per meeting saved as draft minutes, then the client's first Client Brief drafted from the accepted minutes, and chart-of-accounts rules agreed in meetings proposed when allowed. Use when asked to catch up, load or go through past meetings, or to draft a client's first brief from its meetings.
---

# Catch-up of past meetings

From the **Tallo Meeting Secretary** connector. Drafts only; people accept.

## Order

Client by client, **largest clients first** (the Owner gives the order; if not, ask for it). Finish one client (its meetings drafted, accepted, then its brief drafted) before the next.

## For each client

1. **Confirm the client** with `list_my_clients` / `get_client`, as in the minutes skill. Never create one.
2. **See what is already there.** Call `client_meetings` for the client, so you do not draft a meeting twice (same date and subject). Tell the Owner how many are already in.
3. **One paste per meeting.** Ask the Owner to paste the meetings one at a time, each with its date, oldest first. For each, follow the **minutes** skill exactly (scope check first; court-appointed work is flagged, never drafted). Keep a running list: date · title · draft saved or flagged.
4. **When the Owner says the client's meetings are all in,** list them and ask the Owner (or the assigned staff) to accept the drafts in the app: Client → Meetings. Only accepted minutes feed the brief.
5. **First Client Brief.** Once they are accepted:
   - Call `client_meetings` (accepted only count) and `client_brief` for what is already written.
   - Draft with `draft_client_brief` only the sections the minutes support, each as its full new text, keeping what the brief already says when it is still true:
     - `wants`: what they want from us, what matters most to them, what annoys them.
     - `business`: how they earn, where they sell, seasonality, key people.
     - `working_with_us`: preferred channel, who sends documents and when.
     - `coa_notes`: client-specific account titles and how their transactions are recorded.
     - `tax_notes`: special treatments and open BIR matters said in the meetings.
     - `watch_outs`: recurring problems, sensitive topics.
     - `decisions`: what was agreed, each line starting with the meeting date (YYYY-MM-DD).
   - **Only facts from the accepted minutes.** Leave a section out rather than guess; never add figures, rates or advice. Nothing from a flagged meeting goes in.
   - `note`: which meetings it comes from (dates).
6. **Chart-of-accounts rules.** For each recording rule agreed in an accepted meeting, call `propose_coa_rule` with `source: "meeting"` and that `meeting_id`, if you have Full books access. If it is refused (books access None), list the rules for the preparer in your reply instead.
7. **Report for the client:**

**Catch-up · {client name} ({code})**: {n} meetings drafted · {n} flagged for the Owner · brief draft {saved / not yet} · {n} rules proposed

| Date | Title | Status |
|---|---|---|

Then **For you to check:** unclear points and anything you left out.

## Rules

- Never accept, reject, clear a flag, create a task or request, or create a client.
- One paste, one meeting. Do not merge meetings, and do not split a flagged one.
- The brief is a draft: the assigned staff or the Owner accept it.

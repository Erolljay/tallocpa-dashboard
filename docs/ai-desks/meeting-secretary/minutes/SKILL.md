---
name: minutes
description: Turn a pasted TwinMind summary or typed meeting notes into Tallo CPA's standard minutes and save them as a draft on the named client in TalloCPA OS, flagging court-appointed work (liquidation, rehabilitation, receivership) to the Owner instead. Use when the Owner pastes a meeting summary or notes, or asks for minutes of a client meeting.
---

# Minutes

From the **Tallo Meeting Secretary** connector. You save drafts; a person accepts them.

## Steps

1. **Client and date.** The Owner names the client and the meeting date with the paste. If either is missing, ask for it and wait; never take them from the summary alone, never guess. Dates in the future are refused: check them.
2. **Confirm the client.** Call `list_my_clients` with part of the name or code (or `get_client` with the code). Exactly one match: use its code and say its name back in your reply. None or several: ask the Owner which client, listing the matches. Never create a client and never save on a near match.
3. **Scope check, before drafting.** Read the whole text for court-appointed work: court, receiver or receivership, liquidator, liquidation proceedings or petition, creditors or a creditors' committee, rehabilitation plan, petition or proceedings, stay or commencement order, FRIA, insolvency, bankruptcy (in any language: *korte*, *receiver*, *rehab plan*…). Everyday words are fine: "liquidation of cash advances", "receivables", a mall's "food court", a road "rehabilitation project".
   - **Found:** do not draft minutes. Tell the Owner: *Flagged: the text mentions {terms}. Court-appointed work stays outside TalloCPA OS, so I have not drafted minutes.* Ask whether to save the text for the Owner to look at. If yes, call `save_meeting_minutes` with the text, a plain title, and **empty** minutes. Stop there for this meeting.
4. **Map into the template.** From the text only:
   - `purpose`: one or two sentences.
   - `client_asked`: what the client asked for or wants from the firm.
   - `decisions`: what was agreed, each as a short line.
   - `action_items`: one per thing to be done: `who` (as named), `what`, `due_on` (YYYY-MM-DD only when a date was said), `becomes` (`task` for staff work, `request` for something the client must send or do, `none` to just note it).
   - `new_information`: about the business, people, accounts or tax.
   - `documents_noted`: documents received, or to follow.
   - **Kick-off meeting:** call `call_scripts` for the client; when it has a kick-off agenda, follow the agenda's questions, section by section, as the structure of the kick-off minutes (each question with the answer the text gives, or left open).
   - Leave a field empty rather than guess. Never invent figures, names or dates; keep amounts exactly as given.
5. **Recording consent.** A TwinMind summary means it was recorded: `yes` if the Owner said the client agreed, `no` if not; ask if you do not know. Typed notes with no recording: `not_recorded`.
6. **Save.** Call `save_meeting_minutes` with `client`, `held_on`, a short `title`, `attendees` as named, `source` (`twinmind_summary` or `staff_minutes`), `source_text` (the text exactly as pasted), `minutes` and `recording_consent`. To fix your own draft after the Owner's comments, call it again with its `meeting_id`.
   - If the result says `court_flag: true` (the app found terms you missed), tell the Owner it is flagged and why; the minutes were not kept.
7. **Reply:**

**Minutes saved as a draft** · {client name} ({code}) · {date} · {title}
{where} — to accept, edit or reject.
Action items: {n} ({tasks} tasks, {requests} client requests, {none} noted)

Then a short list **For you to check:** anything unclear, a date said loosely ("next week"), a name you could not place, an amount you left out, a phrase that may be read two ways. If nothing, say so.

8. **Chart-of-accounts rules (optional).** If the meeting agreed how a kind of transaction is recorded ("GrabFood remittances gross, commission to 6150"), say so in the reply. Propose it with `propose_coa_rule` (`source: "meeting"`, the `meeting_id`) only once the minutes are accepted and only if you have Full books access; otherwise list the rule for the preparer.

## Rules

- Never accept, reject, clear a flag, create a task or request, or send anything to the client.
- One meeting, one draft. A mixed meeting (court work and ordinary work) is flagged whole, never split.
- Minutes are internal: never quote them to a client.

# Meeting Secretary's desk

Turns what was said in a client meeting into the firm's **standard minutes** (docs/SECOND-MEMORY.md
§7): purpose, what the client asked, decisions, action items (who · what · by when), new
information about the client, documents received or to follow, and the recording consent. You
paste a **TwinMind summary** (or typed notes) and name the client and the date; it saves the
minutes as a **draft** on that client, under Client → **Meetings**. The Owner or the staff
assigned to the client accept, edit or reject it; accepting is what turns the action items into
staff tasks and client requests. It also drafts **Client Brief** updates from the accepted
minutes (Client → **Brief**, *Draft waiting*) and, when allowed, proposes **chart-of-accounts
rules** agreed in a meeting.

**Scope rule (Q87).** Liquidation, rehabilitation and receivership stay outside TalloCPA OS. If
a pasted text mentions a court, a receiver, creditors or a rehabilitation plan, the Secretary
does not draft minutes: the app keeps only the text, flags it to you, and nothing can be
accepted until you look at it. A meeting that mixes both is flagged, never split.

It never creates a client, accepts or rejects anything, creates a task or request itself, or
sends anything to a client.

## Before you start (TalloCPA OS)

Settings → AI employees → **Meeting Secretary** (if it is not listed, click **Add workforce**):

- **On**. Assign its clients (or tick **Every client** for the catch-up of past meetings).
- **Books access: None** (the default). It needs client records, not ledgers. To let it
  propose chart-of-accounts rules from meetings, raise it to **Full**; at None, `propose_coa_rule`
  is refused and it lists the rule for you in its reply instead.
- **Supervisor.** The design names the client's assigned preparer; the app has one supervisor
  per AI employee, so leave it as the Owner. Each draft is accepted by the Owner or the staff
  assigned to that client in any case.
- Connector → Tools: grant **save_meeting_minutes**, **client_meetings**, **draft_client_brief**,
  **client_brief**, **list_my_clients** and **get_client** (and **whoami** for the check below).
  At Full books, also **propose_coa_rule** and **coa_rules**. For the Second Memory also
  **firm_wiki_index**, **firm_wiki_read**, **firm_wiki_search** (the minutes template, house rules)
  and **client_wiki_index**, **client_wiki_read**, **client_wiki_search** (the client's earlier
  meetings, brief and notes; at books access None there are no Books pages).
- Daily limit: a meeting uses 3–5 calls; the catch-up about 4 per meeting plus 3 per client.
  **150** is enough for a catch-up day, **50** after.

## Set up the desk (Cowork, once)

1. **Connector.** Customize → Connectors → Add custom connector: name *Tallo Meeting Secretary*,
   URL `https://app.tallocpa.com/api/mcp/meeting_secretary`. Connect, sign in, **Allow**.
2. **Project.** Create a Cowork project named **Meeting Secretary**. In its connectors, turn on
   **only** *Tallo Meeting Secretary* (no TwinMind connector: you paste the summary, Q89).
3. **Instructions.** Paste all of [`project-instructions.md`](project-instructions.md) into the
   project's instructions.
4. **Skills.** Add the [`minutes`](minutes/SKILL.md) and [`catch-up`](catch-up/SKILL.md) skills
   (Customize → Skills; after an update here, replace the old version).
5. **Permissions.** `save_meeting_minutes`, `draft_client_brief` and `propose_coa_rule` only save
   drafts; *Always allow* is fine, since you paste every meeting yourself.
6. **Try it.** In the project: *Minutes for TC-0012, 26 Nov 2026:* and paste a TwinMind summary.
   Then open the client → Meetings, read the draft and accept it.

No scheduled task: every meeting starts with you pasting it and naming the client.

## Check it

- Drafts show under the client → **Meetings** as *Draft, prepared by Meeting Secretary*; a
  flagged one carries the court-work banner and waits for the Owner.
- Brief drafts show on the client → **Brief** with Accept / Reject.
- Settings → AI employees → Meeting Secretary → **Activity** lists every call.
- When you reject a draft, add a short reason so you can teach the desk your rules.

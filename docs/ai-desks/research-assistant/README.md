# Research Assistant's desk

Drafts the firm's **Industry Playbooks** and **BIR Audit Rules** cards, each point with
its source and a "valid as of" date, and every month checks the BIR site for new RMOs,
RRs and RMCs (docs/SECOND-MEMORY.md §10.2, §12.1, §13.2). Everything it writes is a
**draft for the Owner**: a playbook section waits under Settings → Industries → *industry* →
**Playbook**, a card under Settings → **BIR Audit Rules** as *Draft, Prepared by Research
Assistant*. The Owner approves or returns each one. It never touches an approved or
on-hold card, and it gives no tax advice: until the Owner approves, a draft is research.

**No client data.** It works from the official BIR texts and the firm's own reference
(industries, playbooks, audit rules). It sees no client, return, book or document.

## Before you start (TalloCPA OS)

Settings → AI employees → **Research Assistant** (if it is not listed, click **Add workforce**):

- **On**. Books access stays **None** and there are no clients to assign (no client data).
- Connector → Tools: grant **industry_playbooks**, **audit_rules**, **save_playbook_draft** and **save_audit_rule_draft** (and **whoami** for the check below).
- Daily limit: a monthly watch with a few cards, or one playbook, uses under 30 calls. **50** is enough.

## Set up the desk (Cowork, once)

1. **Connector.** Customize → Connectors → Add custom connector: name *Tallo Research Assistant*, URL `https://app.tallocpa.com/api/mcp/research_assistant`. Connect, sign in, **Allow**.
2. **Project.** Create a Cowork project named **Research Assistant**. In its connectors, turn on *Tallo Research Assistant*, and web search / web fetch so it can read the BIR site (`bir.gov.ph`, `bir-cdn.bir.gov.ph`).
3. **Instructions.** Paste all of [`project-instructions.md`](project-instructions.md) into the project's instructions.
4. **Skill.** Add the [`research`](research/SKILL.md) skill (Customize → Skills; after an update here, replace the old version).
5. **Permissions.** **save_playbook_draft** and **save_audit_rule_draft** only save drafts; they may be *Always allow* if you schedule the watch, otherwise *Ask every time*.
6. **Try it.** In the project: *Draft the tax points of the Retail playbook, with citations.* Then open Settings → Industries → Retail → Playbook and read the draft beside the approved text.
7. **Schedule (monthly).** A scheduled task on the **3rd of each month at 10:00 AM** Manila time, prompt: *Run the monthly BIR issuance watch using the research steps. Draft cards only for issuances on audit, assessment or our clients' industries; never change an approved card. Give me the list of new issuances and what you drafted.*

## Check it

- Drafts show under Settings → BIR Audit Rules (*Prepared by Research Assistant*) and on each industry's Playbook page (*Draft waiting*, with the changes from the approved text).
- Settings → AI employees → Research Assistant → **Activity** lists every call.
- Return a draft with a note when it needs work; the note shows on the section for the next draft.

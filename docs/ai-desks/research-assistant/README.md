# Research Assistant's desk

Drafts the firm's **Industry Playbooks** and **BIR Audit Rules** cards, each point with
its source and a "valid as of" date, and every month checks the BIR site for new RMOs,
RRs and RMCs (docs/SECOND-MEMORY.md §10.2, §12.1, §13.2). Everything it writes is a
**draft for the Owner**: a playbook section waits under Settings → Industries → *industry* →
**Playbook**, a card under Settings → **BIR Audit Rules** as *Draft, Prepared by Research
Assistant*. The Owner approves or returns each one. It never touches an approved or
on-hold card, and it gives no tax advice: until the Owner approves, a draft is research.

It also prepares each **lead's Prospect Brief and discovery call script** (Q98): when a
lead books a discovery call, the app queues the lead; the Research Assistant researches the
business from **public business information only** (a source and date for each fact, no
profiling of people), writes the likely tax profile as **assumptions to confirm**, and
fills the firm's discovery call script template (docs/templates/discovery-call-script.md).
Both wait on the lead's page (Leads → the lead) for the Owner or the lead's reviewer.

**No client data.** It works from the official BIR texts, the firm's own reference
(industries, playbooks, audit rules) and, since Q98, the **leads' business information
only**: the open, real leads of the brand that are not yet a client. It reads no lead row
itself; two functions give it the business fields and nothing else
(`public.ai_research_leads_needed` for the queue and `public.ai_research_lead` for one lead,
migration `20270118000002_research_lead_fields.sql`): the business name, taxpayer type,
services asked for, the inquiry and its answers, the discovery call times and status, its
own Prospect Brief and the discovery call script. **Never the contact's details**: no
name, email, mobile, booking link or call notes, in the tools or in the database. It sees
no client, return, book, document, meeting, kick-off agenda or proposal. It never contacts
a prospect.

## Before you start (TalloCPA OS)

Settings → AI employees → **Research Assistant** (if it is not listed, click **Add workforce**):

- **On**. Books access stays **None** and there are no clients to assign (no client data).
- Connector → Tools: grant **industry_playbooks**, **audit_rules**, **save_playbook_draft** and **save_audit_rule_draft** (and **whoami** for the check below). For Prospect Briefs (Q98) also grant **prospect_briefs_needed**, **read_lead**, **save_prospect_brief**, **save_discovery_script** and **call_script_template**. For the Firm Wiki also **firm_wiki_index**, **firm_wiki_read** and **firm_wiki_search** (firm knowledge only; the Client Wiki tools are not for the Research Assistant: it has no client data).
- Daily limit: a monthly watch with a few cards, or one playbook, uses under 30 calls; a Prospect Brief and its script about 8. **80** is enough.

## Set up the desk (Cowork, once)

1. **Connector.** Customize → Connectors → Add custom connector: name *Tallo Research Assistant*, URL `https://app.tallocpa.com/api/mcp/research_assistant`. Connect, sign in, **Allow**.
2. **Project.** Create a Cowork project named **Research Assistant**. In its connectors, turn on *Tallo Research Assistant*, and web search / web fetch so it can read the BIR site (`bir.gov.ph`, `bir-cdn.bir.gov.ph`) and, for Prospect Briefs, a business's public pages (its website, Facebook page, Google Business Profile, DTI / SEC listings, news).
3. **Instructions.** Paste all of [`project-instructions.md`](project-instructions.md) into the project's instructions.
4. **Skills.** Add the [`research`](research/SKILL.md) and [`prospect-brief`](prospect-brief/SKILL.md) skills (Customize → Skills; after an update here, replace the old version).
5. **Permissions.** **save_playbook_draft** and **save_audit_rule_draft** only save drafts; they may be *Always allow* if you schedule the watch, otherwise *Ask every time*.
6. **Try it.** In the project: *Draft the tax points of the Retail playbook, with citations.* Then open Settings → Industries → Retail → Playbook and read the draft beside the approved text.
7. **Schedule (Prospect Briefs, every few hours on workdays).** A scheduled task **Monday to Friday at 8:40 AM, 11:40 AM, 2:40 PM and 5:10 PM** Manila time, prompt: *Run the prospect-brief skill: prepare the Prospect Brief and the discovery call script for every lead waiting in prospect_briefs_needed. Public business information only, a source and date for each fact, no profiling of people, assumptions marked to confirm; never contact the prospect. Give me one line per lead.* Set **save_prospect_brief** and **save_discovery_script** to *Always allow* for the scheduled runs (they only save drafts).
8. **Schedule (monthly).** A scheduled task on the **3rd of each month at 10:00 AM** Manila time, prompt: *Run the monthly BIR issuance watch using the research steps. Draft cards only for issuances on audit, assessment or our clients' industries; never change an approved card. Give me the list of new issuances and what you drafted.*

## Check it

- Drafts show under Settings → BIR Audit Rules (*Prepared by Research Assistant*) and on each industry's Playbook page (*Draft waiting*, with the changes from the approved text).
- Settings → AI employees → Research Assistant → **Activity** lists every call.
- Return a draft with a note when it needs work; the note shows on the section for the next draft.
- Prospect Briefs: book a test call on a lead (or wait for one), run the skill, then open Leads → the lead: the **Prospect Brief** card (Draft, assumptions labeled, sources with links and dates, **Mark reviewed**) and the **Discovery call script** card (questions as a checklist, **Mark ready**). The discovery call form's **Follow the script's questions** puts them in the call notes.
- Settings → **Call script templates** shows the two templates the AI employees start from.

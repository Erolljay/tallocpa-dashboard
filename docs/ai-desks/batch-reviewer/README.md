# Batch Reviewer's desk

Reviews every sales or purchases register a client sends in bulk from the portal (or
staff upload) before it reaches the books. For each waiting file it reads the app's
findings — totals against earlier months, every customer's or supplier's TIN and name
against the firm's directory, and the account title the client used before for each
party — and saves **one review** per file: a memo, and an account title and a note for
the rows that need one. It **suggests**; staff choose the account titles and post the
file from its review page (Clients → the client → Batch upload → *Review*).

A file cannot be posted until this review is saved. Only the Owner can post without
it, with a written reason (for when the desk is down and a deadline is close).

## Before you start (TalloCPA OS)

Settings → AI employees → **Batch Reviewer** (add it with *Add the standard workforce* if it is not listed):

- **On**; Books access **Full** (needed to suggest account titles from the client's history and chart); assign its clients, or tick **Every client** for every bookkeeping client.
- Connector → Tools: grant **batches_to_review**, **read_batch** and **suggest_batch_review** (and the shared ones you want, e.g. who am I, my clients). For the Second Memory also **client_wiki_index**, **client_wiki_read**, **client_wiki_search** (the client's brief and notes) and **firm_wiki_index**, **firm_wiki_read**, **firm_wiki_search**.
- Supervisor: the preparer (or leave blank for the Owner).

## Set up the desk (Cowork, once)

1. **Connector.** Customize → Connectors → Add custom connector: name *Tallo Batch Reviewer*, URL `https://app.tallocpa.com/api/mcp/batch_reviewer`. Connect, sign in, **Allow**.
2. **Project.** Create a Cowork project named **Batch Reviewer**. In its connectors, turn on **only** *Tallo Batch Reviewer*.
3. **Instructions.** Paste all of [`project-instructions.md`](project-instructions.md) into the project's instructions.
4. **Skill.** Add the [`batch-review`](batch-review/SKILL.md) skill (Customize → Skills; after an update here, replace the old version).
5. **Try it.** In the project: *Review the batch files waiting.*
6. **Permissions.** Set the connector's tools to **Always allow** (Customize → Connectors → Tallo Batch Reviewer), or a scheduled run waits for a click.
7. **Schedule.** A scheduled task **every hour from 8:00 AM to 6:00 PM, Monday to Saturday, Manila time** (Owner, 29 November 2026), prompt: *Review the batch files waiting, using the batch-review steps. Suggest only; never post. Tell me in one line how many files you reviewed and anything that failed.* An hourly run with nothing waiting ends in one line and costs little.

## Check it

- Each file it reviewed shows *Review by Batch Reviewer* on its review page, with its memo, and its account title and note on the rows.
- When staff post, the review is marked accepted with how many of its account titles were taken ("Posted: 41 of 45 suggested account titles taken"). That is its correction rate (Settings → AI employees → Batch Reviewer → Scores).
- Settings → AI employees → Batch Reviewer → **Activity** lists every call.

# Taskman's desk (the Owner's task assistant)

Tell Taskman in Cowork what needs doing, in your own words:

> *Joy: collect the 2307s from Molo Foods for February by Friday, high. And put the BIR visit for Jaro Trading on my calendar Tuesday 9 AM.*

Taskman shows each task (who, what, client, month, due date, priority, notes) and each
calendar event as a **draft in the chat**. Nothing is written until you approve it **in
Cowork**: you say "go" (or change it), and Cowork asks you once more before every write.
Then the task appears in TalloCPA OS, the person gets the usual notification ("Taskman (for
you) gave you a task …"), and the task's notes say *Created by Taskman for you*.

**Owner-only.** This desk is yours alone. Staff keep creating tasks in the app as usual.

**What Taskman may do** (the one written exception to "AI employees only draft", AGENTS.md):

- Create staff tasks for you or any staff member, for a client and month, with a due date, priority and notes. The person must work on that client, the same rule as in the app.
- Change or close (done / cancelled) only the tasks it created or your own tasks. Never a billable job (closing one bills the client: you do that in the app) and never a task waiting on the client or the reviewer.
- Add, move or cancel events on **your own** Google Calendar, through Cowork's Google Calendar connector.

It touches nothing else: no returns, documents, books, payments, requests, clients, nor anyone else's calendar.

## Before you start (TalloCPA OS)

Settings → AI employees → **Taskman** (if it is not listed, click **Add workforce**):

- **On**; Books access stays **None**; **Every client** ticked (it may file a task under any client).
- Connector → Tools: grant **find_staff**, **list_tasks**, **add_task**, **update_task** and **set_task_status** (and **list_my_clients** to look clients up by name).

## Set up the desk (Cowork, once)

1. **Connector.** Customize → Connectors → Add custom connector: name *Tallo Taskman*, URL `https://app.tallocpa.com/api/mcp/taskman`. Connect, sign in, **Allow**.
2. **Project.** Create a Cowork project named **Taskman**. In its connectors, turn on **Tallo Taskman** and **Google Calendar** (your own Google account), and nothing else.
3. **Instructions.** Paste all of [`project-instructions.md`](project-instructions.md) into the project's instructions.
4. **Skill.** Add the [`taskman`](taskman/SKILL.md) skill (Customize → Skills; after an update here, replace the old version).
5. **Permissions (important).** Customize → Connectors:
   - **Tallo Taskman:** set **add_task**, **update_task** and **set_task_status** to **Ask every time** (never "Always allow"): this is your approval of every task. **find_staff**, **list_tasks** and **list_my_clients** may be Always allow.
   - **Google Calendar:** set creating, changing and deleting events to **Ask every time**.
6. **Try it.** In the project: *Give Joy a task to follow up Molo Foods' February sales invoices by Friday.* Check the draft, say *go*, approve Cowork's prompt, and open the link it gives you.
7. **No schedule.** Taskman works when you ask; it has no scheduled task.

## Check it

- Every task it creates has *Created by Taskman for …* in its notes, and shows in **Tasks** like any other.
- Settings → AI employees → Taskman → **Activity** lists every call, with what it created or changed.
- If something goes wrong, cancel the task in the app; switch Taskman **Off** to stop it at once.

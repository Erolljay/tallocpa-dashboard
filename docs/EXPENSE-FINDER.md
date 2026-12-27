# Expense finder

One more way documents come in, beside the portal upload, Telegram and the upload link. The client connects **their own email**, the finder lists the **invoices and receipts** in it, and the client sends the ones they choose. What they send goes through the same review as every other document. Off for every client until staff switch it on (client page → *Invoices from email*).

One staff tool comes with it: **Missing receipts**.

## 1. What the client does

1. Portal → Upload → *Find invoices in your email* → *Connect Gmail* or *Connect Outlook*. Other email services: save the files and upload them as now.
2. Choose the month. The finder looks at the emails of that month and the first 10 days after it, 200 emails at most.
3. It lists the invoices found (ticked), the ones it is not sure of (not ticked), and emails that read like a receipt but have no file. Each file gets a new name, `2026-12-05 Globe Telecom 8841207.pdf`, which the client can change.
4. The client opens any of them to check, unticks what is personal, and presses *Send*. Files already sent are marked *Sent* and cannot be sent twice.

A sent file is a purchase receipt marked *Email* in the client's Inbox: same storage, OCR, review, return to client, and month rules (migration `20270213000001_expense_finder.sql`).

How it sorts: by fixed rules on the file name, subject and sender (`src/lib/email-finder/classify.ts`). No AI, so no cost per search. Payslips, bank and card statements, medical and identity papers are never listed.

## 2. "We cannot read the client's email": what that means

True, and tested (`src/lib/email-finder/email-finder.test.ts`):

- The search runs **in the client's own browser**. The mailbox's permission, the emails and the files found never reach our server or database. We receive only the files the client sends, plus two fingerprints of each (so it is not sent twice).
- The permission lasts about an hour, is kept in the page's memory, and ends when the client leaves the page or presses *Disconnect*. No lasting permission (refresh token) is asked for.
- The page asks Google and Microsoft for sender, subject, date, file names and sizes only. The text of an email is not downloaded.

What it does not mean, and what the client is told on the page:

- **Google and Microsoft have no "invoices only" permission.** Their screen says the app can read all email, because for that hour the page could. What limits it is this page's own code, not Google.
- The match is by words, so the list can show a file that is not an invoice, or a personal one. The client decides; we see nothing until they send it.

## 3. Setting it up (Owner)

Nothing is needed to merge: without the two settings below the finder shows nowhere.

**Gmail.** Use a separate Google Cloud project, not the firm's internal one (that one only works for tallocpa.com accounts).

1. Enable the Gmail API. OAuth consent screen: *External*; scope `gmail.readonly`; the website's privacy policy must describe this use.
2. Credentials → OAuth client ID → *Web application* → Authorized JavaScript origin `https://app.tallocpa.com`. No secret is used.
3. Vercel → `EMAIL_FINDER_GOOGLE_CLIENT_ID`. Redeploy.

| Google's stage | Who can use it | Cost | Limits |
|---|---|---|---|
| **Testing** | Up to 100 Gmail addresses you add by name | Free | Each approval lasts 7 days; the client sees that Google has not checked the app |
| **Verified** | Any client | Google charges nothing itself | Google's review takes several weeks. `gmail.readonly` is a *restricted* permission: Google may also ask for a yearly security assessment by an outside lab, when the data goes through a server. Ours does not, but Google decides. |

**Outlook, Hotmail and Microsoft 365.** Microsoft Entra → App registrations → accounts in any organization and personal accounts → platform *Single-page application* → redirect `https://app.tallocpa.com/email-finder-return.html` → delegated permission `Mail.Read`. Vercel → `EMAIL_FINDER_MICROSOFT_CLIENT_ID`. Free. Many companies' Microsoft accounts need their own administrator to approve it.

Then switch it on for a client on its page.

Sources: Google, [Restricted scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification) and [Manage app audience](https://support.google.com/cloud/answer/15549945); Microsoft, [Configure user consent](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/manage-app-consent-policies).

## 4. Missing receipts (staff)

Inbox → Purchases & Expenses → a client → *Missing receipts*. Open or paste the month's bank or card statement (CSV, or cells from Excel). The page matches each payment to one receipt and lists **only the payments with none**.

- **Matched:** the amount (or the amount less tax withheld) agrees, and the invoice is dated from 60 days before to 7 days after the payment. When the bank's description does not name the supplier it says *Amount only: check*.
- **In dollars:** a foreign supplier's payment at a believable rate. The link opens the invoice; entering its pesos comes with foreign digital services in the Books ([docs/FOREIGN-SERVICES.md](FOREIGN-SERVICES.md), a change of its own, best put live first: until then a dollar invoice reads as pesos).
- **No supplier's receipt:** bank charges, BIR/SSS/PhilHealth/Pag-IBIG, payroll, cash withdrawn, card and loan payments.
- **Email to the client:** a draft that lists what is missing, to copy, change and send. It is written from the list, with no AI. Nothing is sent by the app.

There is no bank feed: the app has no bank connection today, so the statement is the source. It is read in the browser and not saved.

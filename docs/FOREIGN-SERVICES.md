# Foreign digital services and the 1600-VT

Google, Zoom, Canva and the like bill in dollars. This is how they go in the Books, on the SLP and on the monthly 1600-VT.

> **Draft.** Tried on made-up data only. The deadline rule is UNVERIFIED like the others until the Owner marks it checked.

## 1. Entering one (staff)

The invoice comes in like any other: portal, Telegram, email or staff upload. An invoice from a known foreign supplier is held from bulk approval, automatic approval and the Document Clerk until staff open it.

On its page, *Billed in a foreign currency?* takes:

- the currency and the amount before VAT;
- who accounts for the 12% VAT;
- the **pesos the card or bank took, or the rate on the day it was paid** (the rate works out the pesos);
- the date paid, which decides the month of the 1600-VT.

The peso figures become the figures to approve. The foreign side (amount, currency, rate, date) stays behind the document in `foreign_services`.

**Books > Reports > Foreign digital services** lists them for the taxable year, with the invoices in the Inbox that look foreign and have no peso amount yet.

## 2. What happens to the VAT

| | VAT-registered client | Non-VAT client |
|---|---|---|
| **Supplier charged no VAT** | The client withholds 12% and remits it on the 1600-VT (ATC WV080). Input VAT on the 2550Q only once that month's 1600-VT is filed. | Withholds it the same way (RMC 47-2025, Q18). The VAT is part of the cost. |
| **Supplier charged the 12%** | Nothing left to withhold, as far as we found. Held for the reviewer: we found no rule that lets the client claim it on the invoice alone. | Part of the cost. |

Basis: Tax Code Sec. 114(D) as added by RA 12023; RR 3-2025 Sec. 6(B)(1) and 7(C); RMC 47-2025 Q18 and Q28; RMO 13-2025 (ATC WV080).

## 3. In the Books

A $100.00 service paid at 58.25, VAT withheld and claimed:

| | Debit | Credit |
|---|---|---|
| Expense | 5,825.00 | |
| Input VAT | 699.00 | |
| Card or bank | | 5,825.00 |
| VAT Withheld Payable - Non-residents (2056) | | 699.00 |

Not claimed (or a non-VAT client): the expense is 6,524.00 and there is no input VAT. It passes through Accounts Payable as every cash purchase does. Paying the 1600-VT clears 2056. The entry is dated by the document's date; the 1600-VT goes by the date paid, so an invoice dated in one month and paid in the next shows in 2056 a month before its return.

## 4. The 1600-VT

- Saving a service with VAT withheld opens **that month's** 1600-VT under Filings, due on the 10th of the next month. A month with none gets no return. If the entry was a mistake, the worksheet says nothing was withheld and the Owner can delete the return.
- **The app never assumes one was filed.** The Books list names the months to check. A month paid more than 60 days ago is opened with the Owner's *Create past returns*.
- The worksheet follows the January 2018 form: items 13 to 27 and the Monthly Alphalist of Payees, plus the list of invoices with their currency and rate.
- It waits until the month's foreign invoices are approved. Once it is filed, its invoices cannot be taken back or added to unless it is amended.

## 5. The SLP and the 2550Q

The SLP and its DAT file do not change: a claimed one is a purchase of services, one not claimed goes with the exempt purchases. The SLP needs the supplier's TIN when there is input VAT.

On the 2550Q (April 2024), claimed ones go on **Item 45, Services Rendered by Non-Residents**, not in the domestic purchases of Item 44. The eBIRForms file carries them there too.

## 6. Not built

- An eBIRForms file and an alphalist DAT for the 1600-VT: type it in eBIRForms from the worksheet.
- A rate source: staff type the pesos or the rate.
- Withholding by a government client (ATC WV090).

# BIR benchmark rates (RMO 5-2012, Annex "B")

**Verification status: UNVERIFIED.** Claude typed this from the scan on 29 Nov 2026. A second person must check every row of `rmo-5-2012-annex-b.csv` against `rmo-5-2012-annex-b-scan.pdf` before anyone relies on it.

| Checked by | Date | Rows checked | Corrections made |
| --- | --- | --- | --- |
| | | | |

## What it is

- **Title:** "Acceptable Benchmark Rates", issued under Revenue Memorandum Order (RMO) No. 5-2012, as of **October 16, 2012**.
- **Annex "B"**, for **Revenue Region Nos. 5 (Caloocan), 6 (Manila), 7 (Quezon City) and 8 (Makati)**.
- Approved by the Commissioner of Internal Revenue (Kim S. Jacinto-Henares). Certified correct by the Deputy Commissioner as Chairman of the Benchmarking Committee (Nelson M. Aspe).
- 79 industry rows, typed from a 4-page photo scan.

## Files

| File | What it holds |
| --- | --- |
| `rmo-5-2012-annex-b.csv` | The table, one row per industry |
| `rmo-5-2012-annex-b-scan.pdf` | The original scan. Use it to check the CSV. |

The pages of the scan are not in row order. Rows 1–21 are on PDF page 2, rows 22–42 on page 4, rows 43–63 on page 3, and the last 16 rows on page 1. The `page` column gives the PDF page for each row. Page 1 has no row numbers. Its rows are numbered 64–79, following on from row 63 (the table is in alphabetical order, so the sequence carries on).

## Columns

| Column | Meaning |
| --- | --- |
| `row_no` | Row number from the left margin of the scan. Rows 64–79 are numbered by Claude (see above). |
| `page` | Page of the scan PDF that holds the row |
| `psic` | Philippine Standard Industrial Classification code as printed. Blank where the scan has none. Some rows have two codes, e.g. `5521/5529`. |
| `industry` | Industry name exactly as printed, including "(IND)" / "(NON-IND.)" |
| `taxpayer_kind` | `IND` (individual), `NON-IND` (non-individual: corporations, partnerships) or blank if the name does not say |
| `respondents` | "Respondent" on the scan: the number of taxpayers whose returns were used for the benchmark |
| `model_pct` | "Model (%)" as printed, without the % sign. The scan does not define it. |
| `gpr` | Gross profit rate, % of sales |
| `it_rate` | Income tax as % of sales |
| `vat_rate` | VAT as % of sales |
| `confidence` | `high` or `low`. `low` means at least one character was faint, cut off or ambiguous. |
| `note` | What is uncertain, and other remarks about the scan |

All numbers are as printed: no rounding and no % signs. The "Worksheet No." column is empty on the scan, so the CSV leaves it out.

## Owner's note (29 Nov 2026)

BIR examiners still use these benchmarks today, so the firm keeps using them too. **We use them as a benchmark only: a risk indicator, never a target.**

## House rule

**Never adjust a client's figures to meet a benchmark.** When a client's gross profit, income tax or VAT as a % of sales is well below the benchmark, ask the client for the reason and for the documents that support it. File the explanation with the working papers. Do not change the numbers.

## Limits

- **Metro Manila only.** These rates are for Revenue Regions 5–8. Our clients are in Iloilo, so the rates are only a reference for them.
- **2012 data.** The rates were set before the TRAIN (2018) and CREATE (2021) tax changes. The IT rate is the least reliable figure, because income tax rates and bases have changed since then. GPR holds up better.
- **Scan quality.** Pages 1 and 4 were photographed at a slant. On those pages, each industry name was matched to its figures by counting rows and following the ruling lines. The counts agree, with 16 rows on page 1 and 21 on page 4. Six rows are marked `low`: 27, 53, 56, 72, 76 and 78. Their notes say which digit is in doubt.

## Rows for the firm's first industries

**Retail**

- 18, 19 Garments - retail (NON-IND / IND)
- 23, 24 Hardware (NON-IND / IND)
- 48, 49 Other retail in specialized store (NON-IND / IND)
- 53, 54 Pharmaceuticals (IND / NON-IND)
- 70 Retail - electrical supply (NON-IND)
- 71 Retail - office machines, equipment
- 72, 73 Retail - office supplies (NON-IND / IND)
- 74 Retail sale via stall & markets
- 75 Sale of household appliances
- 76, 77 Sale of motor parts (NON-IND / IND)
- 14, 15 Gasoline station (fuel) / fuel, LPG (IND), if relevant
- Trading or wholesale: 20, 21 garments - wholesale; 32 machinery & equipment (wholesale); 40 wholesale of food (IND); 51 other wholesaling; 52 other wholesaling - general merchandise (NON-IND)

**Service**

- 1 Advertising
- 4 BPO / call centers
- 5 Business & management consultancy services
- 26, 27 Investigation / security services (NON-IND / IND)
- 28 IT / software consultancy
- 29, 30 Labor recruitment / labor-manpower recruitment
- 33 Management & administrative services
- 34 Manpower services (NON-IND)
- 47 Other business activities
- 50 Other service activities
- 55, 56 Printing services (NON-IND / IND)
- 57, 58 Private medical, dental & other health activities (NON-IND / IND)
- 59 Professionals - accounting/auditing
- 60 Professionals - legal activities
- Also: 6 cargo handling & freight forwarding; 11 freight & forwarding; 13 trucking / forwarding; 22 hairdressing; 79 tours & travel agencies

**Construction**

- 7 Construction (NON-IND), PSIC 4520
- 8 Construction (IND), PSIC 4520
- 46 Other building completion activities (NON-IND), PSIC 4539
- Related suppliers: 36 manufacturing - concrete, cement, etc.; 35 manufacturing - fabricated metals

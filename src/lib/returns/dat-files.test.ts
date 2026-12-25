import { describe, expect, it } from "vitest";
import { topDatFiles } from "./dat-files";
import { cert2307, ctxFor, doc, purchase, sale } from "./forms/business/testing";
import { form2550Q } from "./forms/business/vat";
import { form1601EQ } from "./forms/withholding/form-1601eq";
import { form1604E } from "./forms/withholding/form-1604e";

const Q1 = { periodStart: "2026-01-01", periodEnd: "2026-03-31" };

describe("DAT files at the top of a worksheet", () => {
  it("are the monthly SLS, SLP and SAWT and their Excel lists, not the CSVs", () => {
    const ctx = ctxFor({
      form: "2550Q", ...Q1, client: { vatRegistered: true },
      documents: [
        sale({ month: "2026-01", partyName: "Walk-in", total: 11_200 }),
        purchase({ month: "2026-02", partyName: "Supplier", partyTin: "333-444-555-00000", vatable: 1_000, vat: 120, total: 1_120, slpCategory: "other_goods" }),
        cert2307({ month: "2026-03", partyName: "Agency", partyTin: "222-333-444-00000", atc: "WV010", total: 1_000, withholding: 50 }),
      ],
    });
    const all = form2550Q.attachments!(ctx, form2550Q.compute(ctx));
    expect(topDatFiles(all).map((a) => a.kind)).toEqual(["sls_dat_2026-01", "sls_xlsx", "slp_dat_2026-02", "slp_xlsx", "sawt_dat_2026-03", "sawt_xlsx"]);
  });

  it("are the QAP of each month and its Excel list on the 1601-EQ", () => {
    const ctx = ctxFor({ form: "1601-EQ", ...Q1, documents: [doc("bir_2307_issued", { month: "2026-01", partyName: "Lessor", partyTin: "333-444-555-00000", atc: "WC100", total: 1_000, withholding: 50 })] });
    const all = form1601EQ.attachments!(ctx, form1601EQ.compute(ctx));
    expect(topDatFiles(all).map((a) => a.kind)).toEqual(["qap_dat_2026-01", "qap_xlsx"]);
  });

  it("are the yearly alphalist of the 1604-E, not its CSV", () => {
    const ctx = ctxFor({ form: "1604-E", periodStart: "2026-01-01", periodEnd: "2026-12-31", documents: [doc("bir_2307_issued", { month: "2026-01", partyName: "Lessor", partyTin: "333-444-555-00000", atc: "WC100", total: 1_000, withholding: 50 })] });
    expect(topDatFiles(form1604E.attachments!(ctx, form1604E.compute(ctx))).map((a) => a.kind)).toEqual(["alphalist_dat"]);
  });
});

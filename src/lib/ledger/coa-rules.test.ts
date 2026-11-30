import { describe, expect, it } from "vitest";
import { matchRule, orderRules, ruleFromRow, ruleLabel, ruleMatches, type CoaRule } from "./coa-rules";

const SALES_ONLINE = { id: "a-4020", code: "4020", name: "Sales – Online" };
const ADVANCES = { id: "a-1150", code: "1150", name: "Advances to Officer" };
const PROFESSIONAL = { id: "a-6100", code: "6100", name: "Professional Fees" };
const SUPPLIES = { id: "a-6200", code: "6200", name: "Office Supplies" };

let n = 0;
const rule = (r: Partial<CoaRule> & Pick<CoaRule, "match_kind" | "match_value">, account = SALES_ONLINE): CoaRule => ({
  id: `r${++n}`,
  account_id: account.id,
  account,
  note: "",
  priority: 100,
  status: "active",
  ...r,
});

describe("ruleMatches", () => {
  it("matches words in the party's name without case or punctuation", () => {
    const r = rule({ match_kind: "party_contains", match_value: "GrabFood" });
    expect(ruleMatches(r, { party_name: "GRABFOOD Philippines, Inc." })).toBe(true);
    expect(ruleMatches(r, { party_name: "grabfood.ph" })).toBe(true);
    expect(ruleMatches(r, { party_name: "Foodpanda" })).toBe(false);
    expect(ruleMatches(r, { party_name: null })).toBe(false);
  });

  it("matches a named party by its name, ignoring case and Corp./Inc.", () => {
    const r = rule({ match_kind: "party", match_value: "Jaro Hardware Corp." });
    expect(ruleMatches(r, { party_name: "JARO HARDWARE CORPORATION" })).toBe(true);
    expect(ruleMatches(r, { party_name: "Jaro Hardware Annex" })).toBe(false);
  });

  it("matches a named party by TIN: the first nine digits, and the branch only when one is given", () => {
    const head = rule({ match_kind: "party", match_value: "123-456-789-00000" });
    expect(ruleMatches(head, { party_tin: "123456789", party_name: "Anyone" })).toBe(true);
    expect(ruleMatches(head, { party_tin: "123-456-789-00002" })).toBe(true);
    expect(ruleMatches(head, { party_tin: "987-654-321-00000" })).toBe(false);
    const branch = rule({ match_kind: "party", match_value: "123-456-789-00002" });
    expect(ruleMatches(branch, { party_tin: "123-456-789-00002" })).toBe(true);
    expect(ruleMatches(branch, { party_tin: "123-456-789-00000" })).toBe(false);
    expect(ruleMatches(branch, { party_tin: null, party_name: "123-456-789-00002" })).toBe(false);
  });

  it("matches the ATC and the document type without case", () => {
    expect(ruleMatches(rule({ match_kind: "atc", match_value: "WC158" }), { atc: "wc158" })).toBe(true);
    expect(ruleMatches(rule({ match_kind: "atc", match_value: "WC158" }), { atc: "WC160" })).toBe(false);
    expect(ruleMatches(rule({ match_kind: "document_kind", match_value: "purchase_receipt" }), { doc_type: "PURCHASE_RECEIPT" })).toBe(true);
    expect(ruleMatches(rule({ match_kind: "document_kind", match_value: "purchase_receipt" }), { doc_type: "sales_invoice" })).toBe(false);
  });
});

describe("matchRule", () => {
  it("applies the rule with the lowest priority number first", () => {
    const late = rule({ match_kind: "party_contains", match_value: "gcash", priority: 50 }, SUPPLIES);
    const first = rule({ match_kind: "party_contains", match_value: "gcash", priority: 10, note: "Owner's personal GCash: never an expense" }, ADVANCES);
    const m = matchRule({ party_name: "GCash payment" }, [late, first]);
    expect(m?.account).toEqual(ADVANCES);
    expect(m?.rule.id).toBe(first.id);
  });

  it("on equal priority, prefers the narrower match", () => {
    const byKind = rule({ match_kind: "document_kind", match_value: "purchase_receipt" }, SUPPLIES);
    const byAtc = rule({ match_kind: "atc", match_value: "WI010" }, PROFESSIONAL);
    const byName = rule({ match_kind: "party_contains", match_value: "reyes" }, ADVANCES);
    expect(matchRule({ doc_type: "purchase_receipt", atc: "WI010" }, [byKind, byAtc])?.account).toEqual(PROFESSIONAL);
    expect(matchRule({ doc_type: "purchase_receipt", atc: "WI010", party_name: "Atty. Reyes" }, [byKind, byAtc, byName])?.account).toEqual(ADVANCES);
  });

  it("ignores proposed and retired rules", () => {
    const proposed = rule({ match_kind: "party_contains", match_value: "grab", status: "proposed", priority: 1 }, SUPPLIES);
    const retired = rule({ match_kind: "party_contains", match_value: "grab", status: "retired", priority: 2 }, ADVANCES);
    expect(matchRule({ party_name: "Grab" }, [proposed, retired])).toBeNull();
    const active = rule({ match_kind: "party_contains", match_value: "grab", priority: 90 });
    expect(matchRule({ party_name: "Grab" }, [proposed, retired, active])?.account).toEqual(SALES_ONLINE);
    expect(orderRules([proposed, retired, active]).map((r) => r.id)).toEqual([active.id]);
  });

  it("returns null when nothing matches, and carries the reason in the label", () => {
    const r = rule({ match_kind: "party_contains", match_value: "GrabFood", note: "gross of commission; commission goes to 6150" });
    expect(matchRule({ party_name: "Foodpanda" }, [r])).toBeNull();
    const m = matchRule({ party_name: "GrabFood" }, [r])!;
    expect(m.label).toBe("Rule: Supplier or customer name contains “GrabFood” → 4020 Sales – Online — gross of commission; commission goes to 6150");
    expect(ruleLabel(rule({ match_kind: "document_kind", match_value: "purchase_receipt" }, SUPPLIES))).toBe("Rule: Document type is Purchase or expense receipt → 6200 Office Supplies");
  });

  it("reads a Supabase row with an embedded account", () => {
    const r = ruleFromRow({ id: "x", match_kind: "atc", match_value: "WC158", account_id: "a", note: null, priority: 5, status: "active", account: [{ id: "a", code: "4010", name: "Sales" }] });
    expect(r).toMatchObject({ note: "", priority: 5, account: { code: "4010" } });
    expect(matchRule({ atc: "WC158" }, [r])?.account.code).toBe("4010");
  });
});

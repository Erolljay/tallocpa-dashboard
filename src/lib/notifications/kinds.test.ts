import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { clientKindsFor, kindsFor, NOTIFICATION_KINDS, type NotificationKindInfo } from "./kinds";

const entries = Object.entries(NOTIFICATION_KINDS) as [string, NotificationKindInfo][];

describe("whose alert each client kind is", () => {
  it("every client kind has a side, staff kinds have none", () => {
    for (const [kind, info] of entries) expect([kind, info.side !== undefined]).toEqual([kind, info.audience === "client"]);
  });

  it("matches the database's routing (private.client_alert_side)", () => {
    const sql = readFileSync(path.resolve(import.meta.dirname, "../../../supabase/migrations/20270207000002_client_alert_roles.sql"), "utf8");
    const body = sql.slice(sql.indexOf("function private.client_alert_side"), sql.indexOf("$$;", sql.indexOf("function private.client_alert_side")));
    for (const clause of body.matchAll(/when p_kind (?:in|=) ([^;]*?) then '(\w+)'/g)) {
      for (const [, kind] of clause[1].matchAll(/'(\w+)'/g)) expect([kind, (NOTIFICATION_KINDS as Record<string, NotificationKindInfo>)[kind].side]).toEqual([kind, clause[2]]);
    }
    for (const [kind, info] of entries) if (info.side) expect(body).toContain(`'${kind}'`);
  });
});

describe("clientKindsFor", () => {
  it("an approver sees every client kind: a maker's alert reaches them when the client has no maker", () => {
    expect(clientKindsFor(["approver"])).toEqual(kindsFor("client", null));
    expect(clientKindsFor(["both"])).toEqual(kindsFor("client", null));
  });

  it("a maker sees only the maker's, a viewer none, and several businesses add up", () => {
    expect(clientKindsFor(["maker"])).toEqual(["documents_requested", "request_from_firm", "meeting_cancelled"]);
    expect(clientKindsFor(["viewer"])).toEqual([]);
    expect(clientKindsFor(["viewer", "maker"])).toEqual(["documents_requested", "request_from_firm", "meeting_cancelled"]);
  });
});

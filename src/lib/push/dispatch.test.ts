import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));

const { alertPayload, dispatchPhoneAlerts } = await import("./dispatch");
const { NOTIFICATION_KINDS } = await import("@/lib/notifications/kinds");

const P256DH = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const device = (id: string) => ({ id, endpoint: `https://web.push.apple.com/${id}`, p256dh: P256DH, auth: "BTBZMqHH6r4Tts7J_aSIgg" });
const row = (id: number, devices = [device("d1")]) => ({ id, kind: "statement_issued", href: "/portal/billing", is_staff: false, devices });

function fakeAdmin(rows: unknown[]) {
  const finished: unknown[] = [];
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    if (fn === "claim_phone_alerts") return { data: rows, error: null };
    finished.push(args);
    return { data: null, error: null };
  });
  return { admin: { rpc } as unknown as SupabaseClient, rpc, finished };
}

describe("alertPayload", () => {
  it("has a plain wording for every kind, with no blanks to fill (no names or amounts can get in)", () => {
    for (const [kind, info] of Object.entries(NOTIFICATION_KINDS)) {
      const p = JSON.parse(alertPayload({ id: 7, kind, href: "/portal/x", is_staff: info.audience === "staff" }));
      expect(p.title).toBe(info.alert);
      expect(p.title.length).toBeLessThan(60);
      expect(p.title).not.toMatch(/[₱{}$[\]]/);
      expect(p.tag).toBe("n-7");
    }
  });

  it("opens the notification's page, or the list when it has none", () => {
    expect(JSON.parse(alertPayload({ id: 1, kind: "statement_issued", href: "/portal/billing?month=2026-11", is_staff: false })).url).toBe("/portal/billing?month=2026-11");
    expect(JSON.parse(alertPayload({ id: 1, kind: "statement_issued", href: null, is_staff: false })).url).toBe("/portal/notifications");
    expect(JSON.parse(alertPayload({ id: 1, kind: "task_assigned", href: null, is_staff: true })).url).toBe("/app/notifications");
  });

  it("still says something for a kind it does not know", () => {
    expect(JSON.parse(alertPayload({ id: 1, kind: "new_kind", href: null, is_staff: true })).title).toBe("You have a new notification");
  });
});

describe("dispatchPhoneAlerts", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    // The published example keys of RFC 8291, section 5.
    vi.stubEnv("VAPID_PUBLIC_KEY", "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8");
    vi.stubEnv("VAPID_PRIVATE_KEY", "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw");
    vi.stubEnv("VAPID_SUBJECT", "mailto:hello@tallocpa.example");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("does nothing at all until the alert keys are set", async () => {
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    const { admin, rpc } = fakeAdmin([row(1)]);
    expect(await dispatchPhoneAlerts(admin)).toEqual({ claimed: 0, sent: 0, failed: 0, skipped: 0 });
    expect(rpc).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends to each device; one that works is enough, and gone ones are forgotten", async () => {
    fetchMock.mockImplementation(async (url: string) => new Response(null, { status: url.endsWith("old") ? 410 : 201 }));
    const { admin, finished } = fakeAdmin([row(1, [device("old"), device("new")])]);
    expect(await dispatchPhoneAlerts(admin)).toEqual({ claimed: 1, sent: 1, failed: 0, skipped: 0 });
    expect(finished).toEqual([{ p_id: 1, p_status: "sent", p_error: null, p_gone: ["old"] }]);
  });

  it("tries again later when no device could be reached", async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 503 }));
    const { admin, finished } = fakeAdmin([row(1)]);
    expect((await dispatchPhoneAlerts(admin)).failed).toBe(1);
    expect(finished).toEqual([{ p_id: 1, p_status: "failed", p_error: "web.push.apple.com answered 503", p_gone: [] }]);
  });

  it("skips when every device is gone or there is none", async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 410 }));
    const { admin, finished } = fakeAdmin([row(1), row(2, [])]);
    expect((await dispatchPhoneAlerts(admin)).skipped).toBe(2);
    expect(finished).toEqual([
      { p_id: 1, p_status: "skipped", p_error: "no device", p_gone: ["d1"] },
      { p_id: 2, p_status: "skipped", p_error: "no device", p_gone: [] },
    ]);
  });

  it("never throws, so it cannot stop the emails", async () => {
    const admin = { rpc: vi.fn(async () => { throw new Error("database away"); }) } as unknown as SupabaseClient;
    expect((await dispatchPhoneAlerts(admin)).error).toBe("database away");
  });
});

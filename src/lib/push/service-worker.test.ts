/** The service workers' phone alert part (public/push-alerts.js), run in a sandbox that stands in for the browser. */
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

const pub = (f: string) => readFileSync(path.resolve(import.meta.dirname, "../../../public", f), "utf8");
const ORIGIN = "https://app.tallocpa.example";

interface FakeWindow {
  url: string;
  focus: () => Promise<void>;
  navigate: (url: string) => Promise<void>;
}

function worker(file: string, windows: FakeWindow[] = []) {
  const handlers: Record<string, (e: unknown) => void> = {};
  const showNotification = vi.fn(async () => undefined);
  const openWindow = vi.fn(async () => undefined);
  const self: Record<string, unknown> = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: (e: unknown) => void) => { handlers[type] = fn; },
    registration: { showNotification },
    clients: { matchAll: async () => windows, openWindow, claim: async () => undefined },
    skipWaiting: async () => undefined,
  };
  const context = vm.createContext({ self, URL, importScripts: (f: string) => vm.runInContext(pub(f.slice(1)), context) });
  vm.runInContext(pub(file), context);
  const fire = async (type: string, event: Record<string, unknown>) => {
    let done: Promise<unknown> = Promise.resolve();
    handlers[type]({ ...event, waitUntil: (p: Promise<unknown>) => { done = p; } });
    await done;
  };
  const push = (data: unknown) => fire("push", { data: data === undefined ? null : { json: () => (typeof data === "string" ? JSON.parse(data) : data) } });
  const tap = (url: unknown) => {
    const close = vi.fn();
    return fire("notificationclick", { notification: { close, data: { url } } }).then(() => close);
  };
  return { handlers, showNotification, openWindow, push, tap };
}

describe("phone alerts in the service workers", () => {
  it("both apps' workers show alerts; the staff one leaves page loads alone", () => {
    expect(Object.keys(worker("portal-sw.js").handlers).sort()).toEqual(["activate", "fetch", "install", "notificationclick", "push"]);
    expect(Object.keys(worker("staff-sw.js").handlers).sort()).toEqual(["activate", "install", "notificationclick", "push"]);
  });

  it("shows the alert it was sent", async () => {
    const w = worker("staff-sw.js");
    await w.push({ title: "A return needs your approval", body: "Tap to open it.", url: "/portal/returns", tag: "n-7" });
    const [title, options] = w.showNotification.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(title).toBe("A return needs your approval");
    expect(options).toMatchObject({ body: "Tap to open it.", tag: "n-7" });
    expect((options.data as { url: string }).url).toBe("/portal/returns");
  });

  it("always shows something, even for an empty or broken message (an iPhone stops alerts that show nothing)", async () => {
    for (const bad of [undefined, "{oops", null, {}]) {
      const w = worker("staff-sw.js");
      await w.push(bad);
      expect((w.showNotification.mock.calls[0] as unknown as [string])[0]).toBe("You have a new notification");
    }
  });

  it("opens the alert's page on a tap", async () => {
    const w = worker("staff-sw.js");
    const close = await w.tap("/app/filings/f1");
    expect(close).toHaveBeenCalled();
    expect(w.openWindow).toHaveBeenCalledWith(`${ORIGIN}/app/filings/f1`);
  });

  it("uses the window already open, in the same app", async () => {
    const win = (url: string) => ({ url: ORIGIN + url, focus: vi.fn(async () => undefined), navigate: vi.fn(async () => undefined) });
    const portal = win("/portal");
    const staff = win("/app/inbox");
    const w = worker("staff-sw.js", [portal, staff]);
    await w.tap("/app/filings/f1");
    expect(staff.focus).toHaveBeenCalled();
    expect(staff.navigate).toHaveBeenCalledWith(`${ORIGIN}/app/filings/f1`);
    expect(portal.navigate).not.toHaveBeenCalled();
    expect(w.openWindow).not.toHaveBeenCalled();
  });

  it("opens a new window when the open one cannot be moved to the page", async () => {
    const stuck = { url: `${ORIGIN}/app`, focus: vi.fn(async () => undefined), navigate: vi.fn(async () => { throw new TypeError("not controlled"); }) };
    const w = worker("staff-sw.js", [stuck]);
    await w.tap("/app/tasks");
    expect(w.openWindow).toHaveBeenCalledWith(`${ORIGIN}/app/tasks`);
  });

  it("never opens another website or another part of this one", async () => {
    for (const bad of ["https://evil.example/app", "//evil.example/app", "/auth/signout", "/application", "javascript:alert(1)", undefined]) {
      const w = worker("portal-sw.js");
      await w.tap(bad);
      expect(w.openWindow).toHaveBeenCalledWith(`${ORIGIN}/`);
    }
  });
});

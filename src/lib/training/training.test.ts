import { describe, expect, it } from "vitest";
import { heldForTraining } from "./gate";
import { afterLesson, moduleProgress, nextStep, searchLessons, tracksLabel, type TrainingModule } from "./progress";

const lesson = (id: string) => ({ id, key: id, title: `Lesson ${id}`, minutes: 3, needs_check: false });
const mod = (id: string, lessons: string[]): TrainingModule => ({ id, key: id, title: `Module ${id}`, summary: "", tracks: ["all"], lessons: lessons.map(lesson) });

describe("training before work", () => {
  it("holds the working pages and leaves the training and notifications open", () => {
    for (const p of ["/app", "/app/work", "/app/documents", "/app/clients/x/books", "/app/settings", "/app/scripts"]) expect(heldForTraining(p), p).toBe(true);
    for (const p of ["/app/training", "/app/training/inbox/check-one", "/app/training/certificate", "/app/notifications", "/app/settings/notifications"]) expect(heldForTraining(p), p).toBe(false);
  });

  it("never touches the client portal, sign-in or a page that only looks alike", () => {
    for (const p of ["/portal", "/portal/reports", "/login", "/", "/application"]) expect(heldForTraining(p), p).toBe(false);
    expect(heldForTraining("/app/training-notes")).toBe(true);
  });
});

describe("training progress", () => {
  const a = mod("a", ["a1", "a2"]);
  const b = mod("b", ["b1"]);

  it("opens the test once every lesson is read", () => {
    expect(moduleProgress(a, new Set(["a1"]), [])).toEqual({ read: 1, lessons: 2, minutes: 6, passed: false, testOpen: false });
    expect(moduleProgress(a, new Set(["a1", "a2", "b1"]), ["a"])).toMatchObject({ read: 2, passed: true, testOpen: true });
  });

  it("continues at the first unread lesson, then the test, then the next module", () => {
    expect(nextStep([a, b], new Set(["a1"]), [])?.href).toBe("/app/training/a/a2");
    expect(nextStep([a, b], new Set(["a1", "a2"]), [])?.href).toBe("/app/training/a/test");
    expect(nextStep([a, b], new Set(["a1", "a2"]), ["a"])?.href).toBe("/app/training/b/b1");
    expect(nextStep([a, b], new Set(), ["a", "b"])).toBeNull();
  });

  it("goes from a lesson to the next one, and from the last to the test", () => {
    expect(afterLesson(a, "a1").href).toBe("/app/training/a/a2");
    expect(afterLesson(a, "a2").href).toBe("/app/training/a/test");
  });

  it("finds lessons by every word, titles first", () => {
    const list = [{ title: "Close a quarter", body_md: "Payroll is posted." }, { title: "Load payroll", body_md: "Post it." }];
    expect(searchLessons(list, "payroll").map((l) => l.title)).toEqual(["Load payroll", "Close a quarter"]);
    expect(searchLessons(list, "payroll quarter")).toHaveLength(1);
    expect(searchLessons(list, "  ")).toEqual([]);
  });

  it("names the tracks", () => {
    expect(tracksLabel(["staff"])).toBe("Staff");
    expect(tracksLabel(["reviewer", "staff"])).toBe("Staff and Reviewer");
    expect(tracksLabel(["admin", "reviewer", "staff"])).toBe("All tracks");
    expect(tracksLabel([])).toBe("Core");
  });
});

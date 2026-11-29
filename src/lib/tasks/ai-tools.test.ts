import { describe, expect, it } from "vitest";
import { ToolRefusal } from "@/lib/mcp/tool";
import { addTask, asRefusal, setTaskStatus, updateTask } from "./ai-tools";

describe("Taskman tools", () => {
  it("turn the database's own refusals into refusals, and keep other errors as errors", async () => {
    const pgError = (code: string, message: string) => Object.assign(new Error(message), { code });
    await expect(asRefusal(() => Promise.reject(pgError("22023", "That person does not work on this client")))).rejects.toBeInstanceOf(ToolRefusal);
    await expect(asRefusal(() => Promise.reject(pgError("42501", "Taskman changes only …")))).rejects.toBeInstanceOf(ToolRefusal);
    await expect(asRefusal(() => Promise.reject(pgError("08006", "connection lost")))).rejects.not.toBeInstanceOf(ToolRefusal);
    await expect(asRefusal(() => Promise.resolve(3))).resolves.toBe(3);
  });

  it("are writes that say the Owner must approve first", () => {
    for (const t of [addTask, updateTask, setTaskStatus]) {
      expect(t.effect).toBe("write");
      expect(t.employees).toEqual(["taskman"]);
      expect(t.description).toMatch(/Only call after the Owner approved this exact task/);
    }
  });

  it("validate their input", () => {
    expect(addTask.input.safeParse({ title: "Collect the 2307s", assignee: "00000000-0000-0000-0000-00000000f602", month: "2026-02-15" }).success).toBe(false);
    expect(addTask.input.safeParse({ title: "Collect the 2307s", assignee: "joy" }).success).toBe(false);
    expect(addTask.input.safeParse({ title: "Collect the 2307s", assignee: "00000000-0000-0000-0000-00000000f602", month: "2026-02-01", priority: "high" }).success).toBe(true);
    expect(setTaskStatus.input.safeParse({ task: "00000000-0000-0000-0000-00000000f602", status: "open" }).success).toBe(false);
  });
});

"use server";

import { revalidatePath } from "next/cache";
import { getIdentity } from "@/lib/auth";
import { closeBooksQuarter, requestBooksQuarterClose, setQuarterCloseCheck } from "@/lib/books/actions";
import { QUARTER_CHECK_ITEMS, type CheckState, type QuarterCheckItem } from "@/lib/lock/quarter-close";

/** Quarter close (quarterly close, step 1). The database decides who may do what. */
export type QuarterState = { ok?: string; error?: string };

const DAY = /^\d{4}-\d{2}-01$/;
const text = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");

function refresh(clientId: string) {
  revalidatePath(`/app/clients/${clientId}/books`, "layout");
  revalidatePath(`/app/clients/${clientId}/returns`);
  revalidatePath("/app");
  revalidatePath("/app/deadlines");
  revalidatePath("/app/review");
  revalidatePath("/app/work");
}

async function run(clientId: string, ok: string, fn: () => Promise<unknown>): Promise<QuarterState> {
  await getIdentity();
  try {
    await fn();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Something went wrong. Try again." };
  }
  refresh(clientId);
  return { ok };
}

/** Ticks a checklist step as done or not applicable, or clears it (state null). */
export async function setQuarterCheckAction(clientId: string, quarter: string, item: QuarterCheckItem, state: CheckState | null, _: QuarterState, form: FormData): Promise<QuarterState> {
  if (!DAY.test(quarter) || !Object.hasOwn(QUARTER_CHECK_ITEMS, item)) return { error: "Unknown step." };
  return run(clientId, state ? "Ticked." : "Cleared.", () => setQuarterCloseCheck(clientId, quarter, item, state, text(form.get("note")).slice(0, 500) || null));
}

export async function requestQuarterCloseAction(clientId: string, quarter: string): Promise<QuarterState> {
  if (!DAY.test(quarter)) return { error: "Choose the quarter." };
  return run(clientId, "Close requested. The reviewer has it.", () => requestBooksQuarterClose(clientId, quarter));
}

export async function closeQuarterAction(clientId: string, quarter: string, _: QuarterState, form: FormData): Promise<QuarterState> {
  if (!DAY.test(quarter)) return { error: "Choose the quarter." };
  return run(clientId, "Quarter closed.", () => closeBooksQuarter(clientId, quarter, text(form.get("note")).slice(0, 500) || null));
}

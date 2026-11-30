"use server";

import { revalidatePath } from "next/cache";
import { requireOwner, requireStaff } from "@/lib/auth";
import { isPlaybookSection, parseCitations } from "@/lib/playbooks/sections";
import { supabaseServer } from "@/lib/supabase/server";

export type PlaybookState = { ok?: string; error?: string };

function refresh(industryId: string) {
  revalidatePath(`/app/settings/industries/${industryId}/playbook`);
  revalidatePath("/app/settings/industries");
}

/**
 * The Owner or a Reviewer saves a playbook section as a new version (docs/SECOND-MEMORY.md
 * §10.2). It goes back to draft, unless the Owner ticks "approve as I save".
 */
export async function savePlaybookSectionAction(industryId: string, section: string, expectedVersion: number, _: PlaybookState, form: FormData): Promise<PlaybookState> {
  const me = await requireStaff();
  if (me.staff.role === "staff") return { error: "Only the Owner or a Reviewer edits a playbook." };
  if (!isPlaybookSection(section)) return { error: "Unknown section." };
  const body = String(form.get("body_md") ?? "").trim();
  if (!body) return { error: "Write the section first." };
  if (body.length > 50000) return { error: "The section is too long (50,000 characters at most)." };
  const citations = parseCitations(String(form.get("citations") ?? ""));
  if ("error" in citations) return { error: citations.error };
  const approve = me.staff.role === "owner" && form.get("approve") === "on";
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("save_playbook_section", {
    p_industry: industryId,
    p_section: section,
    p_body_md: body,
    p_citations: citations.value,
    p_expected_version: expectedVersion,
    p_approve: approve,
  });
  if (error) return { error: error.message };
  refresh(industryId);
  return { ok: approve ? `Saved and approved as version ${data}.` : data === expectedVersion ? "Nothing changed." : `Saved as version ${data}, a draft for the Owner.` };
}

/** The Owner approves the draft version they read. */
export async function approvePlaybookSectionAction(industryId: string, section: string, version: number): Promise<PlaybookState> {
  await requireOwner();
  if (!isPlaybookSection(section)) return { error: "Unknown section." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("approve_playbook_section", { p_industry: industryId, p_section: section, p_version: version });
  if (error) return { error: error.message };
  refresh(industryId);
  return { ok: "Approved. Review again within a year." };
}

/** The Owner returns a draft with a note; an earlier approved text, if any, stays in force. */
export async function returnPlaybookSectionAction(industryId: string, section: string, _: PlaybookState, form: FormData): Promise<PlaybookState> {
  await requireOwner();
  if (!isPlaybookSection(section)) return { error: "Unknown section." };
  const note = String(form.get("note") ?? "").trim();
  if (!note) return { error: "Say what to change." };
  if (note.length > 1000) return { error: "The note is too long (1,000 characters at most)." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("return_playbook_section", { p_industry: industryId, p_section: section, p_note: note });
  if (error) return { error: error.message };
  refresh(industryId);
  return { ok: "Returned with your note." };
}

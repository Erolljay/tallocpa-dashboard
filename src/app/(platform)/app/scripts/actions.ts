"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { scriptQuestions, SCRIPT_KINDS, SCRIPT_LIMITS, TEMPLATES, templateVersion, type ScriptKind } from "@/lib/scripts/templates";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * Staff actions on call scripts and Prospect Briefs (Q98; migration
 * 20270118000001_call_scripts_prospect_briefs.sql). The database decides who may: the
 * Owner or the lead's reviewer for a lead's discovery script and brief, staff with access
 * to the client for its kick-off agenda.
 */

export type ScriptState = { ok?: string; error?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isKind = (k: string): k is ScriptKind => (SCRIPT_KINDS as readonly string[]).includes(k);
/** The page to refresh: a lead's or a client's. */
const pageOf = (kind: ScriptKind, subjectId: string) => (kind === "discovery" ? `/app/leads/${subjectId}` : `/app/clients/${subjectId}`);

function refresh(kind: ScriptKind, subjectId: string) {
  if (kind === "discovery") revalidatePath(pageOf(kind, subjectId));
  else {
    revalidatePath(`/app/clients/${subjectId}/onboarding`);
    revalidatePath(`/app/clients/${subjectId}/meetings/new`);
  }
}

async function save(kind: ScriptKind, subjectId: string, body: string): Promise<ScriptState> {
  if (!UUID.test(subjectId)) return { error: "Not found." };
  const text = body.replace(/\r\n?/g, "\n").trim();
  if (!text) return { error: "Write the script." };
  if (text.length > SCRIPT_LIMITS.body) return { error: `The script is too long (${SCRIPT_LIMITS.body.toLocaleString("en-PH")} characters at most).` };
  const sections = scriptQuestions(text);
  if (sections.length === 0) return { error: "Keep the template's numbered headings (## 1. …): the questions are read from them." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("save_call_script", {
    p_kind: kind,
    p_lead: kind === "discovery" ? subjectId : null,
    p_client: kind === "kickoff" ? subjectId : null,
    p_body_md: text,
    p_questions: sections,
    p_template_version: templateVersion(text) ?? TEMPLATES[kind].version,
  });
  if (error) return { error: error.message };
  refresh(kind, subjectId);
  return { ok: "Saved as a draft." };
}

/** Saves the edited script (a change sends a ready script back to draft). */
export async function saveScriptAction(kind: string, subjectId: string, _: ScriptState, form: FormData): Promise<ScriptState> {
  await requireStaff();
  if (!isKind(kind)) return { error: "Not found." };
  return save(kind, subjectId, String(form.get("body_md") ?? ""));
}

/** Starts the script from the firm's template, for a person to fill. */
export async function startScriptAction(kind: string, subjectId: string): Promise<ScriptState> {
  await requireStaff();
  if (!isKind(kind)) return { error: "Not found." };
  return save(kind, subjectId, TEMPLATES[kind].markdown);
}

/** Marks the script ready for the call or meeting. */
export async function markScriptReadyAction(kind: string, subjectId: string, scriptId: string): Promise<ScriptState> {
  await requireStaff();
  if (!isKind(kind) || !UUID.test(scriptId)) return { error: "Not found." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("mark_call_script_ready", { p_script: scriptId });
  if (error) return { error: error.message };
  refresh(kind, subjectId);
  return { ok: "Marked ready." };
}

/** The Owner or the lead's reviewer marks the Prospect Brief reviewed. */
export async function markBriefReviewedAction(leadId: string, briefId: string): Promise<ScriptState> {
  await requireStaff();
  if (!UUID.test(briefId)) return { error: "Not found." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("mark_prospect_brief_reviewed", { p_brief: briefId });
  if (error) return { error: error.message };
  revalidatePath(`/app/leads/${leadId}`);
  return { ok: "Marked reviewed." };
}

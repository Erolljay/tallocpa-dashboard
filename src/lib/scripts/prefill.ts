/**
 * A call script pre-fills the meeting minutes (Q98). The minutes form (§7 template) gets
 * the script's questions with blank answers, so the person taking the minutes follows the
 * agenda and writes each answer under its question:
 *
 *   - the source text: every section and its questions, each with an empty "Answer:";
 *   - "Documents received / to follow": the questions of the agenda's documents section;
 *   - "Decisions made": the questions of the agenda's decisions section;
 *   - the title and purpose name the script; action items and the other fields stay empty.
 *
 * For a lead's discovery call (leads have no meetings) the same outline starts the call's
 * notes. Pure: no database, no React.
 */
import { EMPTY_MINUTES, LIMITS, type MeetingInitial } from "@/lib/meetings/minutes";
import { SCRIPT_KIND_LABEL, type ScriptKind, type ScriptSection } from "./templates";

/** The blank an answer is written after. */
export const ANSWER = "Answer:";

/** "6. Documents to send (10 minutes)" → "Documents to send". */
export const sectionName = (section: string) => section.replace(/^\d+\.\s*/, "").replace(/\s*\(\d+(?:–\d+)?\s+minutes?\)\s*$/i, "").trim();

/** The questions as an outline with a blank answer under each: "## section", "- question", "  Answer:". */
export function questionOutline(sections: ScriptSection[]): string {
  return sections
    .map((s) => [`## ${s.section}`, ...(s.questions.length ? s.questions.flatMap((q) => [`- ${q}`, `  ${ANSWER} `]) : [`${ANSWER} `])].join("\n"))
    .join("\n\n")
    .slice(0, LIMITS.sourceText);
}

/** A section's questions as blank lines to answer ("- question: "), or "" when the script has no such section. */
function answerLines(sections: ScriptSection[], match: RegExp): string {
  const s = sections.find((x) => match.test(sectionName(x.section)));
  return s ? s.questions.map((q) => `- ${q}: `).join("\n").slice(0, LIMITS.field) : "";
}

/**
 * The minutes form's starting point from a script: the meeting's date (today), title,
 * the outline as the source text, and the documents and decisions sections as blank
 * answers. Nothing else is filled: answers come from the meeting.
 */
export function prefillMinutes(kind: ScriptKind, sections: ScriptSection[], today: string): MeetingInitial {
  const label = SCRIPT_KIND_LABEL[kind];
  return {
    held_on: today,
    title: kind === "kickoff" ? "Kick-off meeting" : "Discovery call",
    attendees: "",
    source_text: questionOutline(sections),
    recording_consent: "not_recorded",
    minutes: {
      ...EMPTY_MINUTES,
      purpose: `${kind === "kickoff" ? "Onboarding kick-off meeting" : "Discovery call"}, following the ${label.toLowerCase()}.`,
      documents_noted: answerLines(sections, /^documents?\b/i),
      decisions: answerLines(sections, /^decisions?\b/i),
      action_items: [],
    },
  };
}

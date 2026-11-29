/** Industry names for the managed list (docs/SECOND-MEMORY.md §10.1). Pure. */

export const INDUSTRY_NAME_MAX = 80;

/** A name as typed: inner spaces collapsed, ends trimmed, 1 to 80 characters. */
export function industryName(raw: unknown): { value: string } | { error: string } {
  const value = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!value) return { error: "Enter the industry's name." };
  if (value.length > INDUSTRY_NAME_MAX) return { error: `Keep the name to ${INDUSTRY_NAME_MAX} characters.` };
  return { value };
}

/** The docs/bir-audit-rules/README.md table: one row per card, in the README's order. */
export interface ReadmeRow {
  file: string;
  date: string;
  status: string;
  summary: string;
}

/** Rows of the table whose last column links a card ("[rmo-22-2026.md](rmo-22-2026.md)"). */
export function readmeRows(markdown: string): ReadmeRow[] {
  const out: ReadmeRow[] = [];
  for (const line of markdown.split("\n")) {
    if (!line.startsWith("|")) continue;
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    const link = /^\[[^\]]+\]\(([^)]+\.md)\)$/.exec(cells[5] ?? "");
    if (cells.length !== 6 || !link) continue;
    out.push({ file: link[1], date: cells[1], status: cells[2], summary: cells[4] });
  }
  return out;
}

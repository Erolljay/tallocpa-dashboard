/**
 * The firm documents kept with the app that go into the Firm Wiki, read from disk
 * at request time. next.config.ts traces these files into the download route
 * (outputFileTracingIncludes), so they ship with the deployed function.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { WikiDoc } from "./firm-wiki";

/** Single files, by repo path. */
export const FIRM_DOC_FILES = ["docs/AI-WORKFORCE.md", "docs/SECOND-MEMORY.md", "docs/DECISIONS.md"] as const;
/** Folders whose Markdown files are all included: the AI desks' SOPs. */
export const FIRM_DOC_FOLDERS = ["docs/ai-desks"] as const;

async function markdownIn(root: string, dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(path.join(root, dir), { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const e of entries) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) out.push(...(await markdownIn(root, rel)));
    else if (e.isFile() && e.name.endsWith(".md")) out.push(rel);
  }
  return out;
}

/** Reads the firm documents under `root` (the project root). A missing file is skipped. */
export async function readFirmDocs(root: string): Promise<WikiDoc[]> {
  const files = [...FIRM_DOC_FILES, ...(await Promise.all(FIRM_DOC_FOLDERS.map((d) => markdownIn(root, d)))).flat()];
  const docs = await Promise.all(
    [...new Set(files)].sort().map(async (repoPath) => {
      try {
        return { repoPath, markdown: await readFile(path.join(root, repoPath), "utf8") };
      } catch {
        return null;
      }
    }),
  );
  return docs.filter((d): d is WikiDoc => d !== null);
}

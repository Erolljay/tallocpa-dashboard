/**
 * The save file of the BIR's offline eBIRForms package (its `savefile` folder), written the
 * way the program writes it. Despite the name it is not well-formed XML: after the XML
 * declaration comes one `<div>field=valuefield=</div>` per field, in the form's own order,
 * then a closing line. Text typed by the user is escaped as JavaScript's escape() does
 * ("ILOILO%20CITY"), except on page 2 and in emails and dates.
 *
 * A return saved but not yet submitted ends at the full stop, with txtFinalFlag 0 and
 * txtEnroll N; the program adds a digit there when the return is submitted, so a file made
 * here never carries one.
 */
import type { Centavos } from "@/lib/returns/types";

export interface EbirLayout {
  /** What `~` stands for in `fields`, e.g. "frm1601c:". */
  prefix: string;
  /** The field order was checked against files with the five-digit branch code. */
  branch5: boolean;
  /** Spacing after the XML declaration, between two fields, and the text after the last one. */
  head: string;
  separator: string;
  tail: string;
  /** One "field=value on an untouched form" per line. */
  fields: string;
}

/** Field (as in the layout, with `~`) → value. */
export type EbirValues = Record<string, string>;

/** The layout's fields in order, with their values on an untouched form. A field can come twice (1702Q's telephone number). */
export function layoutFields(layout: Pick<EbirLayout, "fields">): [field: string, blank: string][] {
  return layout.fields
    .split("\n")
    .filter((l) => l !== "")
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1)];
    });
}

/** JavaScript's (deprecated) escape(), which the program stores typed text with: "SÑA, 1" → "S%D1A%2C%201". */
export function escapeText(v: string): string {
  return v.replace(/[^A-Za-z0-9@*_+\-./]/g, (c) => {
    const n = c.charCodeAt(0);
    return n < 256 ? `%${n.toString(16).toUpperCase().padStart(2, "0")}` : `%u${n.toString(16).toUpperCase().padStart(4, "0")}`;
  });
}

/** The save file. A value for a field the form does not have is a mistake in the mapping, so it throws. */
export function writeSavefile(layout: EbirLayout, values: EbirValues): string {
  const left = new Map(Object.entries(values));
  const divs = layoutFields(layout).map(([field, blank]) => {
    const value = left.get(field) ?? blank;
    // Only the first of two fields with the same name is filled, as in the program's own files.
    left.delete(field);
    const name = field.replace(/^~/, layout.prefix);
    // Unescaped text: nothing that would break the field, and one byte per character (the file is sent as Latin-1).
    return `<div>${name}=${value.replace(/[<>\r\n]/g, " ").replace(/[^\x00-\xFF]/g, "?")}${name}=</div>`;
  });
  if (left.size) throw new Error(`Not on this eBIRForms form: ${[...left.keys()].join(", ")}`);
  return `<?xml version='1.0'?>${layout.head}${divs.join(layout.separator)}${layout.tail}`;
}

// ── Amounts ────────────────────────────────────────────────

const grouped = (pesos: number) => String(pesos).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** 123456 → "1,234.56"; negatives as "-1,234.56". */
export function amount(c: Centavos): string {
  const abs = Math.abs(c);
  return `${c < 0 ? "-" : ""}${grouped(Math.floor(abs / 100))}.${String(abs % 100).padStart(2, "0")}`;
}

/** To the nearest peso (50 centavos and up go up), still in centavos: income tax returns are filed without centavos. */
export function toPeso(c: Centavos): Centavos {
  const r = Math.floor((Math.abs(c) + 50) / 100) * 100;
  return c < 0 && r !== 0 ? -r : r;
}

/** Whole pesos with no decimals, as on the 1702-RT: 123456 → "1,235". */
export function pesos(c: Centavos): string {
  const p = toPeso(c) / 100;
  return `${p < 0 ? "-" : ""}${grouped(Math.abs(p))}`;
}

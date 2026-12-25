/** Ñ and accented letters as plain ones ("Peña" → "Pena"): the BIR's validation modules take plain letters only. */
export const plainLetters = (v: string | null | undefined) => (v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

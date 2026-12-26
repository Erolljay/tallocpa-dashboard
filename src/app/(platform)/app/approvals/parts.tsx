import type { ReactNode } from "react";
import { Notice } from "@/components/ui";

/** A pod's name and what waits in it. */
export function PodHead({ name, counts }: { name: string; counts: [number, string][] }) {
  return (
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
      <h2 className="text-title-3-semibold text-text-primary">{name}</h2>
      <p className="flex flex-wrap gap-x-4 text-body-regular text-text-secondary">
        {counts.filter(([n]) => n > 0).map(([n, what]) => <span key={what}><span className="text-body-medium tabular-nums text-text-primary">{n}</span> {what}</span>)}
      </p>
    </div>
  );
}

export function Group({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="text-body-medium text-text-primary">{title}</h3>
      <p className="max-w-prose text-body-regular text-text-secondary">{hint}</p>
      <ul className="mt-2 divide-y divide-separator-border border-t border-separator-border">{children}</ul>
    </section>
  );
}

/** What an approval left on the list, and why. */
export function Left({ left, nameOf }: { left?: { id: string; why: string }[]; nameOf: (id: string) => string }) {
  if (!left?.length) return null;
  return (
    <Notice tone="waiting">
      <p className="text-body-medium">{left.length} left for you to look at</p>
      <ul className="mt-1 space-y-0.5">
        {left.map((l) => <li key={l.id}>{nameOf(l.id)}: {l.why}</li>)}
      </ul>
    </Notice>
  );
}

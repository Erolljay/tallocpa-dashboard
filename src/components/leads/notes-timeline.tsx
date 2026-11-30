import { RiChat3Line, RiCheckboxCircleLine, RiGlobalLine, RiPhoneLine, RiPushpin2Fill, RiTeamLine, type RemixiconComponentType } from "@remixicon/react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { NoteEntry, NoteSource } from "@/lib/leads/notes";
import { anchorHref, anchorLabel } from "@/lib/notes/notes";

const ICON: Record<NoteSource, RemixiconComponentType> = {
  inquiry: RiGlobalLine,
  discovery_call: RiPhoneLine,
  onboarding: RiCheckboxCircleLine,
  note: RiChat3Line,
  meeting: RiTeamLine,
};

const when = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });

/**
 * The Notes timeline, newest first (pinned notes on top), each entry labelled with where
 * it came from. A note attached to a return, books month, entry or request links there
 * when `clientId` is given; `controls` adds Edit and Delete under a note.
 */
export function NotesTimeline({ entries, nameOf, empty, clientId, controls }: {
  entries: NoteEntry[];
  nameOf: Map<string, string>;
  empty: string;
  clientId?: string;
  controls?: (e: NoteEntry) => ReactNode;
}) {
  if (entries.length === 0) return <p className="text-body-regular text-text-secondary">{empty}</p>;
  return (
    <ol className="flex flex-col">
      {entries.map((e, i) => {
        const Icon = ICON[e.source];
        return (
          <li key={e.key} className="relative flex gap-3 pb-5 last:pb-0">
            {i < entries.length - 1 && <span aria-hidden className="absolute start-4 top-9 bottom-1 w-px bg-separator-border" />}
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-background-tertiary-default">
              <Icon aria-hidden className="size-4 text-foreground-icon-secondary" />
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <p className="flex flex-wrap items-center gap-x-2 text-body-medium text-text-primary">
                {e.label}
                {e.note?.pinned && (
                  <span className="inline-flex items-center gap-1 text-caption-1-semibold text-text-secondary">
                    <RiPushpin2Fill aria-hidden className="size-3.5 text-foreground-icon-secondary" />
                    Pinned
                  </span>
                )}
              </p>
              <p className="text-caption-1-regular text-text-tertiary">
                <time dateTime={e.at}>{when.format(new Date(e.at))}</time>
                {e.author && nameOf.get(e.author) ? ` · ${nameOf.get(e.author)}` : ""}
                {e.note?.editedAt ? " · edited" : ""}
                {e.link && (
                  <>
                    {" · "}
                    <Link href={e.link.href} className="rounded-md text-button-ghost-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-border-focus-ring">
                      {e.link.label}
                    </Link>
                  </>
                )}
                {clientId && e.note?.anchor && (
                  <>
                    {" · on "}
                    <Link href={anchorHref(clientId, e.note.anchor)} className="rounded-md text-button-ghost-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-border-focus-ring">
                      {anchorLabel(e.note.anchor)}
                    </Link>
                  </>
                )}
              </p>
              {e.answers.length > 0 && (
                <dl className="mt-2 grid grid-cols-[minmax(0,8rem)_1fr] gap-x-3 gap-y-1 text-body-regular">
                  {e.answers.map((a) => (
                    <div key={a.question} className="contents">
                      <dt className="text-text-tertiary">{a.question}</dt>
                      <dd className="min-w-0 break-words text-text-primary">{a.answer}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {e.body && <p className="mt-2 whitespace-pre-line break-words text-body-regular text-text-primary">{e.body}</p>}
              {controls?.(e)}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

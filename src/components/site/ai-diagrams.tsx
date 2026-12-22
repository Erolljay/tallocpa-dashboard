import type { RemixiconComponentType } from "@remixicon/react";
import {
  RiArrowDownLine,
  RiArrowRightLine,
  RiBillLine,
  RiBook2Line,
  RiCalculatorLine,
  RiFileList3Line,
  RiFileTextLine,
  RiForbid2Line,
  RiGovernmentLine,
  RiMailCheckLine,
  RiShieldCheckLine,
  RiSparkling2Line,
  RiStore2Line,
  RiTeamLine,
  RiUserAddLine,
} from "@remixicon/react";
import { AI_FLOW, AI_SPLIT, type AiFlowLane } from "@/lib/site/content";
import { cx } from "@/utils/cx";

/*
 * The /ai page's diagrams, drawn in HTML and CSS (no chart library, no client script):
 * the month as a swimlane (You, AI, Our team), the AI-then-person handoff, and the
 * four things AI never does. Every line of text comes from src/lib/site/content.ts
 * or the page itself.
 */

const LANES: { id: AiFlowLane; label: string; sub: string; Icon: RemixiconComponentType }[] = [
  { id: "you", label: "You", sub: "Upload, confirm, approve", Icon: RiStore2Line },
  { id: "ai", label: "AI", sub: "Reads, checks, drafts", Icon: RiSparkling2Line },
  { id: "team", label: "Our team", sub: "Staff, reviewer and CPA", Icon: RiTeamLine },
];
const LANE = Object.fromEntries(LANES.map((l) => [l.id, l])) as Record<AiFlowLane, (typeof LANES)[number]>;

/* Static class maps, so Tailwind sees every class: the card's lane column, and the dashed leader from the rail to it. */
const CARD_COL: Record<AiFlowLane, string> = { you: "col-start-2 md:col-start-2", ai: "col-start-2 md:col-start-3", team: "col-start-2 md:col-start-4" };
const LEADER: Record<AiFlowLane, string | null> = { you: null, ai: "md:col-start-2 md:col-end-3", team: "md:col-start-2 md:col-end-4" };
const CARD_TONE: Record<AiFlowLane, string> = { you: "ai-card-you", ai: "ai-card-ai", team: "ai-card-team" };
const ROW_GRID = "grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-4 md:grid-cols-[3rem_repeat(3,minmax(0,1fr))] md:gap-x-6";

function LaneChip({ lane, className, hidden = false }: { lane: AiFlowLane; className?: string; hidden?: boolean }) {
  const { Icon, label } = LANE[lane];
  return (
    <span aria-hidden={hidden || undefined} className={cx("inline-flex items-center gap-1.5 text-caption-1-semibold", lane === "ai" ? "text-button-ghost-foreground" : "text-text-secondary", className)}>
      <Icon className="size-4 shrink-0" aria-hidden />
      {label}
    </span>
  );
}

/** One month of work as a swimlane: steps run top to bottom, each in the lane of whoever does it. */
/* Step numbers run on across phases: each phase starts after the steps before it. */
const PHASE_START = AI_FLOW.map((_, i) => AI_FLOW.slice(0, i).reduce((sum, p) => sum + p.steps.length, 0));

export function AiSwimlane() {
  return (
    <div className="relative">
      {/* Lane heads: a legend on phones, column heads from md up. */}
      <div aria-hidden className={cx("mb-4 flex flex-wrap gap-x-6 gap-y-3 md:mb-2", "md:grid md:grid-cols-[3rem_repeat(3,minmax(0,1fr))] md:gap-x-6")}>
        <span className="hidden md:block" />
        {LANES.map(({ id, label, sub, Icon }) => (
          <span key={id} className="flex items-center gap-3 md:px-4 md:py-3">
            <span className={cx("grid size-9 shrink-0 place-items-center rounded-xl border", CARD_TONE[id])}>
              <Icon className={cx("size-5", id === "ai" ? "text-button-ghost-foreground" : "text-foreground-icon-secondary")} />
            </span>
            <span className="flex flex-col">
              <span className="text-body-semibold text-text-primary">{label}</span>
              <span className="text-caption-1-regular text-text-secondary max-md:hidden">{sub}</span>
            </span>
          </span>
        ))}
      </div>

      <div className="relative">
        {/* The lanes behind the steps, from md up. Decoration only. */}
        <div aria-hidden className="pointer-events-none absolute inset-0 hidden grid-cols-[3rem_repeat(3,minmax(0,1fr))] gap-x-6 md:grid">
          <span />
          <span className="ai-lane rounded-3xl" />
          <span className="ai-lane ai-lane-ai rounded-3xl" />
          <span className="ai-lane rounded-3xl" />
        </div>
        {/* The rail the step numbers sit on. Decoration only. */}
        <span aria-hidden className="pointer-events-none absolute top-6 bottom-6 start-5 w-px bg-separator-border md:start-6" />

        <div className="relative flex flex-col gap-2 py-2">
          {AI_FLOW.map((phase, pi) => (
            <section key={phase.phase} aria-label={phase.phase} className="flex flex-col">
              <h3 className={cx(ROW_GRID, "pt-4 pb-2")}>
                <span aria-hidden />
                <span className="col-start-2 text-body-2-semibold text-text-secondary md:px-4">{phase.phase}</span>
              </h3>
              <ol className="flex flex-col gap-3" start={PHASE_START[pi] + 1}>
                {phase.steps.map((step, si) => {
                  const n = PHASE_START[pi] + si + 1;
                  const leader = LEADER[step.lane];
                  return (
                    <li key={n} className={cx(ROW_GRID, "items-center")}>
                      <span
                        aria-hidden
                        className={cx(
                          "figure row-start-1 col-start-1 grid size-10 place-items-center justify-self-center rounded-full border text-body-2-semibold md:size-11",
                          step.signoff ? "border-transparent bg-accent-600 text-text-white" : "border-border-button-default bg-background-full text-text-primary",
                        )}
                      >
                        {n}
                      </span>
                      {leader && <span aria-hidden className={cx("row-start-1 hidden h-0 border-t border-dashed border-border-button-hover md:block", leader)} />}
                      <div className={cx("row-start-1 flex flex-col gap-2 rounded-2xl border p-4", CARD_COL[step.lane], CARD_TONE[step.lane])}>
                        <span className="flex flex-wrap items-center justify-between gap-2">
                          <LaneChip lane={step.lane} hidden />
                          {step.signoff && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-background-secondary-default px-2 py-0.5 text-caption-1-semibold text-text-primary">
                              <RiShieldCheckLine className="size-3.5 text-button-ghost-foreground" aria-hidden />
                              Sign-off
                            </span>
                          )}
                        </span>
                        <span className="sr-only">Step {n}, {LANE[step.lane].label}: </span>
                        <p className="text-body-2-regular text-text-primary">{step.text}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

/* Icons by step name, so a new AI_SPLIT row only needs an entry here (unknown steps get the document icon). */
const SPLIT_ICONS: Record<string, RemixiconComponentType> = {
  "Documents you upload": RiFileTextLine,
  "Your books": RiBook2Line,
  "Your returns": RiFileList3Line,
  "BIR mail and payments": RiMailCheckLine,
  Billing: RiBillLine,
  "New clients": RiUserAddLine,
  "BIR registration": RiGovernmentLine,
  Figures: RiCalculatorLine,
};

/** Each area of the work: AI's first pass, an arrow, and the person who decides. */
export function AiHandoff() {
  return (
    <div className="flex flex-col gap-4">
      <div aria-hidden className="hidden grid-cols-[minmax(0,3fr)_minmax(0,4fr)_2rem_minmax(0,4fr)] gap-4 px-1 md:grid">
        <span />
        <LaneChip lane="ai" className="text-body-2-semibold" />
        <span />
        <LaneChip lane="team" className="text-body-2-semibold" />
      </div>
      <ul className="flex flex-col gap-4">
        {AI_SPLIT.map((r) => {
          const Icon = SPLIT_ICONS[r.step] ?? RiFileTextLine;
          return (
            <li
              key={r.step}
              className="grid grid-cols-1 items-stretch gap-3 rounded-3xl border border-border-button-default bg-background-full p-4 md:grid-cols-[minmax(0,3fr)_minmax(0,4fr)_2rem_minmax(0,4fr)] md:gap-4 md:p-3"
            >
              <h3 className="flex items-center gap-3 md:ps-2">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-background-secondary-default">
                  <Icon className="size-5 text-foreground-icon-secondary" aria-hidden />
                </span>
                <span className="text-title-3-semibold text-text-primary">{r.step}</span>
              </h3>
              <div className="ai-card-ai flex flex-col gap-1 rounded-2xl border p-4">
                <LaneChip lane="ai" className="md:sr-only" />
                <span className="text-body-2-regular text-text-primary">{r.ai}</span>
              </div>
              <span aria-hidden className="grid place-items-center text-foreground-icon-tertiary">
                <RiArrowDownLine className="size-5 md:hidden" />
                <RiArrowRightLine className="hidden size-5 md:block" />
              </span>
              <div className="ai-card-team flex flex-col gap-1 rounded-2xl border p-4">
                <LaneChip lane="team" className="md:sr-only" />
                <span className="text-body-2-regular text-text-primary">{r.people}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The four limits, each a card with a stop mark. */
export function AiNever({ items }: { items: string[] }) {
  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((t) => (
        <li key={t} className="flex flex-col gap-4 rounded-3xl border border-border-button-default bg-background-full p-5">
          <span className="grid size-11 place-items-center rounded-full bg-background-secondary-default">
            <RiForbid2Line className="size-6 text-text-error-primary" aria-hidden />
          </span>
          <p className="text-body-regular text-text-primary">{t}</p>
        </li>
      ))}
    </ul>
  );
}

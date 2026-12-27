"use client";

import { useActionState } from "react";
import { RiCheckLine, RiCloseLine } from "@remixicon/react";
import { Button, Card, LinkButton, Notice } from "@/components/ui";
import { submitTestAction, type TestState } from "../../actions";

interface Question {
  id: string;
  prompt: string;
  options: string[];
}

/** One module's test: pick an answer per question, hand it in, and see which were right and why. */
export function TestForm({ moduleId, moduleHref, questions, next, certificate }: {
  moduleId: string;
  moduleHref: string;
  questions: Question[];
  /** Where to go after passing: the next module, or null when this was the last one. */
  next: { href: string; label: string } | null;
  certificate: boolean;
}) {
  const [state, action, pending] = useActionState(submitTestAction.bind(null, moduleId, questions.map((q) => q.id)), {} as TestState);
  const result = state.result;
  const review = new Map(result?.review.map((r) => [r.question, r]));

  return (
    <form action={action} className="flex flex-col gap-4">
      {result && (
        <Card title={result.finished ? "Congratulations! You finished your training." : result.passed ? "You passed" : "Not yet"}>
          <p className="mb-4 text-body-regular text-text-secondary" role="status">
            {result.correct} of {result.total} right.{" "}
            {result.passed ? (result.finished ? "Every module of your training is passed." : "Your progress is saved.") : `You need ${result.pass_mark}%. Go back to the lessons for the ones marked below, then try again.`}
          </p>
          <div className="flex flex-wrap gap-3">
            {result.finished && certificate && <LinkButton href="/app/training/certificate">See your certificate</LinkButton>}
            {result.passed && !result.finished && next && <LinkButton href={next.href}>Next: {next.label}</LinkButton>}
            <LinkButton href={moduleHref} variant="secondary">Back to the lessons</LinkButton>
          </div>
        </Card>
      )}
      {questions.map((q, i) => {
        const r = review.get(q.id);
        return (
          <Card key={q.id}>
            <fieldset disabled={pending}>
              <legend className="mb-3 text-headline-medium text-text-primary">{i + 1}. {q.prompt}</legend>
              <div className="flex flex-col gap-2">
                {q.options.map((o, n) => (
                  <label key={n} className="flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2 text-body-regular text-text-primary hover:bg-background-secondary-hover">
                    <input type="radio" name={q.id} value={n + 1} required className="mt-0.5 size-4 shrink-0 accent-action" />
                    {o}
                  </label>
                ))}
              </div>
              {r && (
                <p className="mt-3 flex items-start gap-2 border-t border-separator-border pt-3 text-body-regular text-text-secondary">
                  {r.right ? <RiCheckLine aria-hidden className="mt-0.5 size-4 shrink-0 text-status-lime-text" /> : <RiCloseLine aria-hidden className="mt-0.5 size-4 shrink-0 text-status-rose-text" />}
                  <span>{r.right ? `Right. ${r.why ?? ""}` : "Not right. Look for it in the lessons."}</span>
                </p>
              )}
            </fieldset>
          </Card>
        );
      })}
      {state.error && <Notice tone="blocked">{state.error}</Notice>}
      <div><Button type="submit" disabled={pending}>{pending ? "Checking…" : result ? "Hand in again" : "Hand in"}</Button></div>
    </form>
  );
}

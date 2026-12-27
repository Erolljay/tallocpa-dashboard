/** How much of the training is done, with its words beside it (never the bar alone). */
export function ProgressBar({ done, total, label }: { done: number; total: number; label: string }) {
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-body-medium text-text-primary">{label}</p>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} className="h-2 overflow-hidden rounded-full bg-background-tertiary-default">
        <div className="h-full rounded-full bg-accent-600" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

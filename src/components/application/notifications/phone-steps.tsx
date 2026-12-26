import { IPHONE_NOTE, phoneSteps } from "@/lib/push/steps";

/** The steps for turning on phone alerts, iPhone and Android side by side. */
export function PhoneStepsList({ appName }: { appName: string }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {phoneSteps(appName).map((p) => (
          <section key={p.phone} className="rounded-2xl bg-background-secondary-default p-4">
            <h3 className="text-headline-medium text-text-primary">{p.phone}</h3>
            <ol className="mt-2 flex list-decimal flex-col gap-1.5 ps-5 text-body-regular text-text-secondary">
              {p.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      <p className="text-caption-1-regular text-text-tertiary">{IPHONE_NOTE}</p>
    </div>
  );
}

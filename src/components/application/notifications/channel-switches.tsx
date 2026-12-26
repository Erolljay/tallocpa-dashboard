"use client";

import { useOptimistic, useState, useTransition } from "react";
import { Switch } from "@/components/base/switch/switch";
import { setEmailPreference, setPhonePreference } from "@/lib/notifications/actions";

export type Channel = "email" | "phone";
const CHANNEL_LABEL: Record<Channel, string> = { phone: "Phone", email: "Email" };
const SAVE = { email: setEmailPreference, phone: setPhonePreference };

export interface SwitchGroup {
  key: string;
  label: string;
  kinds: { kind: string; label: string; email: boolean; phone: boolean }[];
}

/** A switch per kind and channel (email, and phone where the app sends phone alerts), grouped; each change saves at once. */
export function ChannelSwitches({ groups, channels }: { groups: SwitchGroup[]; channels: Channel[] }) {
  const initial = Object.fromEntries(groups.flatMap((g) => g.kinds.flatMap((k) => channels.map((c) => [`${c}:${k.kind}`, k[c]]))));
  const [values, setOptimistic] = useOptimistic(initial, (state: Record<string, boolean>, change: { key: string; on: boolean }) => ({
    ...state,
    [change.key]: change.on,
  }));
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const change = (channel: Channel, kind: string, on: boolean) =>
    startTransition(async () => {
      setOptimistic({ key: `${channel}:${kind}`, on });
      const res = await SAVE[channel](kind, on);
      setError(res.ok ? null : `Could not save: ${res.error}`);
    });

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <p role="alert" className="text-body-regular text-text-error-primary">
          {error}
        </p>
      )}
      {groups.map((g) => (
        <section
          key={g.key}
          aria-labelledby={`group-${g.key}`}
          className="rounded-3xl border border-border-button-default bg-background-primary-default p-5 sm:p-6"
        >
          <div className="mb-2 flex items-end justify-between gap-4">
            <h2 id={`group-${g.key}`} className="text-title-3-semibold text-text-primary">
              {g.label}
            </h2>
            {channels.length > 1 && (
              <div aria-hidden className="flex shrink-0 gap-4">
                {channels.map((c) => (
                  <span key={c} className="w-[42px] text-center text-caption-1-medium text-text-tertiary">
                    {CHANNEL_LABEL[c]}
                  </span>
                ))}
              </div>
            )}
          </div>
          <ul className="flex flex-col divide-y divide-separator-border">
            {g.kinds.map((k) => (
              <li key={k.kind} className="flex items-center justify-between gap-4 py-3">
                <span className="text-body-regular text-text-primary">{k.label}</span>
                <div className="flex shrink-0 gap-4">
                  {channels.map((c) => (
                    <Switch
                      key={c}
                      aria-label={`${k.label}: ${CHANNEL_LABEL[c].toLowerCase()}`}
                      isSelected={values[`${c}:${k.kind}`] ?? true}
                      onChange={(on) => change(c, k.kind, on)}
                      className="shrink-0 pointer-coarse:min-h-11"
                    />
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

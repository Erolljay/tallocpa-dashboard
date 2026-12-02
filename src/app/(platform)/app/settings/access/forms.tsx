"use client";

import { useActionState, useState } from "react";
import { Button, Notice, Select } from "@/components/ui";
import { ACCESS_GROUPS, ACCESS_LEVELS, LEVEL_LABEL, SCOPE_LABEL, type AccessLevel, type ClientScope, type ModuleKey } from "@/lib/access/modules";
import { cx } from "@/utils/cx";
import { saveRoleDefaultsAction, savePersonAccessAction, type AccessState } from "./actions";

type Levels = Record<ModuleKey, AccessLevel>;
/** A person's own levels: null follows their role. */
type Own = Record<ModuleKey, AccessLevel | null>;

function Result({ state, pending }: { state: AccessState; pending: boolean }) {
  if (pending) return null;
  if (state.error) return <Notice tone="blocked">{state.error}</Notice>;
  if (state.ok) return <Notice tone="done">{state.ok}</Notice>;
  return null;
}

/** One table of modules grouped by workflow, with a column per editable cell. */
function ModuleTable({ head, cell }: { head: string[]; cell: (key: ModuleKey, label: string) => React.ReactNode[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[40rem] text-body-regular">
        <thead className="text-body-medium text-text-tertiary">
          <tr>
            <th scope="col" className="pb-2 text-start">Module</th>
            {head.map((h) => (
              <th key={h} scope="col" className="w-48 pb-2 ps-3 text-start">{h}</th>
            ))}
          </tr>
        </thead>
        {ACCESS_GROUPS.map((g) => (
          <tbody key={g.key}>
            <tr>
              <th scope="rowgroup" colSpan={head.length + 1} className="pt-4 pb-1 text-start text-caption-1-semibold text-text-secondary uppercase">
                {g.label}
              </th>
            </tr>
            {g.modules.map((m) => (
              <tr key={m.key} className="border-t border-separator-border align-middle">
                <th scope="row" className="py-2.5 pe-3 text-start font-normal">
                  <span className="block text-body-medium text-text-primary">{m.label}</span>
                  <span className="block text-caption-1-regular text-text-tertiary">{m.description}</span>
                </th>
                {cell(m.key, m.label).map((c, i) => (
                  <td key={i} className="py-2.5 ps-3">{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

/** Reviewer and Staff defaults, side by side. */
export function RoleDefaultsForm({ reviewer, staff }: { reviewer: Levels; staff: Levels }) {
  const [state, action, pending] = useActionState(saveRoleDefaultsAction, {} as AccessState);
  const roles = { reviewer, staff };
  return (
    <form action={action} className="space-y-4">
      <ModuleTable
        head={["Reviewer", "Staff"]}
        cell={(key, label) =>
          (["reviewer", "staff"] as const).map((role) => (
            <Select key={role} name={`${role}.${key}`} defaultValue={roles[role][key]} aria-label={`${label}, ${role === "reviewer" ? "Reviewer" : "Staff"}`}>
              {ACCESS_LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
            </Select>
          ))
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save role defaults"}</Button>
        <Result state={state} pending={pending} />
      </div>
    </form>
  );
}

const keys = ACCESS_GROUPS.flatMap((g) => g.modules.map((m) => m.key)) as ModuleKey[];
const all = (v: AccessLevel | null) => Object.fromEntries(keys.map((k) => [k, v])) as Own;

/**
 * Scanner: sees every client and attaches its papers (client documents, filed returns and
 * proof of payment, remittance files, registration papers); nothing else opens. Edit on
 * those modules is what lets the upload go through; the database still refuses any other
 * change on a client not assigned to them.
 */
const SCANNER: Own = {
  ...all("none"),
  tasks: null,
  calendar: "view",
  clients: "edit",
  documents: "edit",
  filings: "edit",
  remittances: "edit",
  registrations: "edit",
};

const PRESETS: { key: string; label: string; scope: ClientScope | null; levels: Own }[] = [
  { key: "default", label: "Role defaults", scope: "assigned", levels: all(null) },
  { key: "scanner", label: "Scanner: attach files for all clients", scope: "all", levels: SCANNER },
  { key: "view", label: "View only", scope: null, levels: all("view") },
];

/** One person's client scope and levels, with presets. */
export function PersonAccessForm({ userId, name, scope, own, roleDefaults }: { userId: string; name: string; scope: ClientScope; own: Own; roleDefaults: Levels }) {
  const [state, action, pending] = useActionState(savePersonAccessAction.bind(null, userId), {} as AccessState);
  const [clientScope, setClientScope] = useState<ClientScope>(scope);
  const [levels, setLevels] = useState<Own>(own);
  const changed = keys.filter((k) => levels[k] !== null).length;
  return (
    <form action={action} className="space-y-4">
      <div className="flex flex-wrap items-end gap-4">
        <label className="block min-w-64">
          <span className="mb-1.5 block text-body-medium text-text-primary">Which clients</span>
          <Select name="client_scope" value={clientScope} onChange={(e) => setClientScope(e.target.value as ClientScope)}>
            <option value="assigned">{SCOPE_LABEL.assigned}</option>
            <option value="all">{SCOPE_LABEL.all}</option>
          </Select>
        </label>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Quick settings for ${name}`}>
          <span className="text-body-regular text-text-secondary">Quick set:</span>
          {PRESETS.map((p) => (
            <Button
              key={p.key}
              size="sm"
              variant="secondary"
              onClick={() => {
                if (p.scope) setClientScope(p.scope);
                setLevels(p.levels);
              }}
            >
              {p.label}
            </Button>
          ))}
        </div>
      </div>
      {clientScope === "all" && (
        <Notice tone="waiting">
          {name} will see every client, and can attach files to any of them. Anything else (posting, preparing, reviewing, approving, filing) still needs the client assigned to them.
        </Notice>
      )}
      <ModuleTable
        head={["Level"]}
        cell={(key, label) => [
          <Select
            key="level"
            name={`level.${key}`}
            value={levels[key] ?? ""}
            onChange={(e) => setLevels((l) => ({ ...l, [key]: e.target.value === "" ? null : (e.target.value as AccessLevel) }))}
            aria-label={`${label} for ${name}`}
            className={cx(levels[key] !== null && "[&_select]:border-accent-500")}
          >
            <option value="">Role default ({LEVEL_LABEL[roleDefaults[key]]})</option>
            {ACCESS_LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
          </Select>,
        ]}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : `Save ${name}'s access`}</Button>
        <span className="text-caption-1-regular text-text-tertiary">{changed === 0 ? "Follows the role defaults" : `${changed} module${changed === 1 ? "" : "s"} set for this person`}</span>
        <Result state={state} pending={pending} />
      </div>
    </form>
  );
}

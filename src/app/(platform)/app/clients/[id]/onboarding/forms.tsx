"use client";

import { createClient } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { useActionState, useRef, useState, useTransition } from "react";
import { RiCheckLine, RiFileCopyLine } from "@remixicon/react";
import { Button, Field, Input, Notice, Select } from "@/components/ui";
import { CONTACT_ROLES, noApprover, noMaker, ROLE_HINT, ROLE_LABEL, type ContactRole } from "@/lib/contacts/access";
import { CLIENT_FILE_KINDS, type ClientFileKind } from "@/lib/onboarding/files";
import { addClientFile, removeClientFileAction, saveContactRoleAction, saveSalesChannelsAction, startClientFileUpload, tickOnboardingAction, type OnboardingState, type SalesChannelsInput } from "./actions";

/** Attach a proposal, the signed contract or another file. The file goes straight to storage, then it is recorded. */
export function ClientFileForm({ clientId }: { clientId: string }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<ClientFileKind>("proposal");
  const [state, setState] = useState<OnboardingState>({});
  const [busy, setBusy] = useState(false);

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file) return setState({ error: "Choose the file." });
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    setState({});
    try {
      const started = await startClientFileUpload({ clientId, mimeType: file.type, size: file.size });
      if ("error" in started) throw new Error(started.error);
      const storage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
        auth: { persistSession: false, autoRefreshToken: false },
      }).storage.from("client-files");
      const { error } = await storage.uploadToSignedUrl(started.path, started.token, file, { contentType: file.type });
      if (error) throw new Error(error.message);
      const result = await addClientFile({
        clientId,
        kind,
        title: String(fd.get("title") ?? ""),
        path: started.path,
        fileName: file.name,
        mimeType: file.type,
        size: file.size,
        signedOn: kind === "contract" ? String(fd.get("signed_on") ?? "") || null : null,
      });
      setState(result);
      if (result.ok) {
        form.current?.reset();
        setFile(null);
        router.refresh();
      }
    } catch (err) {
      setState({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={form} onSubmit={send} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="What it is" htmlFor="file_kind">
          <Select id="file_kind" value={kind} onChange={(e) => setKind(e.target.value as ClientFileKind)}>
            {Object.entries(CLIENT_FILE_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
        <Field label="Title" htmlFor="file_title" hint="Optional; the file name if blank.">
          <Input id="file_title" name="title" placeholder={kind === "contract" ? "Engagement letter 2027" : kind === "proposal" ? "Proposal, bookkeeping and tax" : ""} />
        </Field>
        {kind === "contract" && (
          <Field label="Signed on" htmlFor="file_signed">
            <Input id="file_signed" name="signed_on" type="date" />
          </Field>
        )}
        <Field label="File (PDF, Word, Excel or photo, up to 20 MB)" htmlFor="file_input">
          <Input id="file_input" type="file" accept="application/pdf,.docx,.xlsx,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="py-1.5" />
        </Field>
      </div>
      <Button type="submit" disabled={busy || !file}>{busy ? "Attaching…" : "Attach"}</Button>
      {state.error && <Notice tone="blocked">{state.error}</Notice>}
    </form>
  );
}

export function RemoveFileButton({ clientId, fileId }: { clientId: string; fileId: string }) {
  const [state, action, pending] = useActionState(async () => removeClientFileAction(clientId, fileId), {} as OnboardingState);
  return (
    <form action={action}>
      <Button type="submit" variant="ghost" size="sm" disabled={pending}>{pending ? "Removing…" : "Remove"}</Button>
      {state.error && <span className="text-caption-1-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

export function TickForm({ clientId, item, done }: { clientId: string; item: string; done: boolean }) {
  const [state, action, pending] = useActionState(tickOnboardingAction.bind(null, clientId, item, !done), {} as OnboardingState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      {!done && <Input name="note" aria-label="Note" placeholder="Note (optional)" className="w-48" />}
      <Button type="submit" variant={done ? "ghost" : "secondary"} size="sm" disabled={pending}>{pending ? "Saving…" : done ? "Untick" : "Mark done"}</Button>
      {state.error && <span className="text-caption-1-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

type Machine = SalesChannelsInput["machines"][number];
const blankMachine = (): Machine => ({ min: "", serial_no: "", ptu_number: "", branch: "", z_frequency: "daily" });

/**
 * Asked at onboarding (Owner, 29 November 2026): does the client use a POS, and does it
 * issue manual invoices to customers who ask? A POS client lists each machine with its
 * MIN and whether it prints a daily Z-reading or a monthly report, so the app knows which
 * Z-readings to expect.
 */
export function SalesChannelsForm({
  clientId,
  usesPos,
  manualInvoices,
  machines,
  canWork,
}: {
  clientId: string;
  usesPos: boolean | null;
  manualInvoices: boolean | null;
  machines: Machine[];
  canWork: boolean;
}) {
  const [pos, setPos] = useState<boolean | null>(usesPos);
  const [manual, setManual] = useState<boolean | null>(manualInvoices);
  const [list, setList] = useState<Machine[]>(machines.length ? machines : [blankMachine()]);
  const [state, setState] = useState<OnboardingState>({});
  const [saving, setSaving] = useState(false);
  const set = (i: number, k: keyof Machine, v: string) => setList((l) => l.map((m, j) => (j === i ? { ...m, [k]: v } : m)));
  const yesNo = (name: string, value: boolean | null, onChange: (v: boolean) => void, label: string) => (
    <fieldset className="space-y-1">
      <legend className="text-body-medium text-text-primary">{label}</legend>
      <div className="flex gap-4 text-body-regular text-text-secondary">
        {[true, false].map((v) => (
          <label key={String(v)} className="flex items-center gap-1.5">
            <input type="radio" name={name} checked={value === v} disabled={!canWork} onChange={() => onChange(v)} />
            {v ? "Yes" : "No"}
          </label>
        ))}
      </div>
    </fieldset>
  );
  const save = async () => {
    if (pos == null || manual == null) return setState({ error: "Answer both questions." });
    setSaving(true);
    setState(await saveSalesChannelsAction(clientId, { usesPos: pos, manualInvoices: manual, machines: list }));
    setSaving(false);
  };

  return (
    <div className="space-y-4">
      {yesNo("uses_pos", pos, setPos, "Does the client use a POS (cash register machine) for its sales?")}
      {pos && (
        <div className="space-y-2">
          <p className="text-body-regular text-text-secondary">Each machine, from its Permit to Use. Its Z-readings are the control total of the POS sales.</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-body-regular">
              <thead className="text-body-medium text-text-tertiary">
                <tr><th className="pb-2 text-start">MIN</th><th className="pb-2 text-start">Serial no.</th><th className="pb-2 text-start">PTU no.</th><th className="pb-2 text-start">Branch</th><th className="pb-2 text-start">Z-reading</th><th className="pb-2" /></tr>
              </thead>
              <tbody>
                {list.map((m, i) => (
                  <tr key={i} className="align-top">
                    {(["min", "serial_no", "ptu_number", "branch"] as const).map((k) => (
                      <td key={k} className="py-1 pe-2">
                        <Input aria-label={`${k.replace("_", " ")} of machine ${i + 1}`} value={m[k]} disabled={!canWork} onChange={(e) => set(i, k, e.target.value)} placeholder={k === "branch" ? "Head office" : ""} />
                      </td>
                    ))}
                    <td className="py-1 pe-2">
                      <Select aria-label={`Z-reading of machine ${i + 1}`} value={m.z_frequency} disabled={!canWork} onChange={(e) => set(i, "z_frequency", e.target.value)}>
                        <option value="daily">Daily</option>
                        <option value="monthly">Monthly report</option>
                      </Select>
                    </td>
                    <td className="py-1">
                      {canWork && list.length > 1 && <Button variant="secondary" size="sm" onClick={() => setList((l) => l.filter((_, j) => j !== i))}>Remove</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {canWork && <Button variant="secondary" size="sm" onClick={() => setList((l) => [...l, blankMachine()])}>Add a machine</Button>}
        </div>
      )}
      {yesNo("manual_invoices", manual, setManual, "Does the client issue manual (booklet) invoices to customers who ask for one?")}
      {canWork && <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>}
      {state.error && <Notice tone="blocked">{state.error}</Notice>}
      {state.ok && <Notice tone="done">{state.ok}</Notice>}
    </div>
  );
}

export interface RoleContact {
  userId: string;
  fullName: string;
  position: string | null;
  role: ContactRole;
}

/**
 * Asked at onboarding (Owner, 26 December 2026): on the client's side, who is the maker,
 * who is the approver, or is one person both? Each choice saves at once; only the Owner
 * changes it. It decides what the person may do and whose alerts they get.
 */
export function ClientRolesForm({ clientId, contacts, isOwner }: { clientId: string; contacts: RoleContact[]; isOwner: boolean }) {
  const [roles, setRoles] = useState<Record<string, ContactRole>>(() => Object.fromEntries(contacts.map((c) => [c.userId, c.role])));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const chosen = contacts.map((c) => roles[c.userId] ?? c.role);

  const change = (userId: string, role: ContactRole) => {
    const before = roles[userId];
    setRoles((r) => ({ ...r, [userId]: role }));
    setError(null);
    setSaved(null);
    start(async () => {
      const r = await saveContactRoleAction(clientId, userId, role);
      if (r.error) {
        setRoles((x) => ({ ...x, [userId]: before }));
        setError(r.error);
      } else setSaved(userId);
    });
  };

  return (
    <div className="space-y-4">
      <ul className="divide-y divide-separator-border">
        {contacts.map((c) => {
          const role = roles[c.userId] ?? c.role;
          return (
            <li key={c.userId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-body-medium text-text-primary">
                  {c.fullName}
                  {c.position && <span className="text-body-regular text-text-secondary"> · {c.position}</span>}
                </p>
                <p className="text-caption-1-regular text-text-secondary">{ROLE_HINT[role]}</p>
              </div>
              {isOwner ? (
                <div className="flex items-center gap-2">
                  {saved === c.userId && <span role="status" className="text-caption-1-regular text-text-secondary">Saved</span>}
                  <Select aria-label={`Role of ${c.fullName}`} value={role} disabled={pending} onChange={(e) => change(c.userId, e.target.value as ContactRole)} className="w-52">
                    {CONTACT_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                  </Select>
                </div>
              ) : (
                <span className="text-body-medium text-text-primary">{ROLE_LABEL[role]}</span>
              )}
            </li>
          );
        })}
      </ul>
      {noApprover(chosen) && <Notice tone="blocked">Nobody here can approve. Returns, billing and payment alerts will reach no one until one person is an approver.</Notice>}
      {noMaker(chosen) && !noApprover(chosen) && <Notice tone="waiting">Nobody here is the maker, so document requests go to the approver.</Notice>}
      {error && <Notice tone="blocked">{error}</Notice>}
      {!isOwner && <p className="text-caption-1-regular text-text-tertiary">Only the Owner changes these.</p>}
    </div>
  );
}

/** Copies the phone alert steps, ready to paste in the client's group chat. Staff send it themselves. */
export function CopyAlertSteps({ message }: { message: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setState("copied");
      setTimeout(() => setState("idle"), 2000);
    } catch {
      setState("failed");
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="secondary" size="sm" onClick={copy}>
        {state === "copied" ? <RiCheckLine aria-hidden className="size-4" /> : <RiFileCopyLine aria-hidden className="size-4" />}
        {state === "copied" ? "Copied" : "Copy the steps as a message"}
      </Button>
      {state === "failed" && <span role="alert" className="text-caption-1-regular text-text-error-primary">Copy did not work here. Select the steps and copy them.</span>}
    </div>
  );
}

import Link from "next/link";
import { Suspense } from "react";
import { Badge, Card, Notice, PageHeader, Skeleton } from "@/components/ui";
import { defaultLevel, isLevel, isModuleKey, LEVEL_LABEL, MODULE_KEYS, moduleLabel, OWNER_ONLY, SCOPE_LABEL, type AccessLevel, type ClientScope, type ModuleKey } from "@/lib/access/modules";
import { requireOwner } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { PersonAccessForm, RoleDefaultsForm } from "./forms";

export default function StaffAccessPage() {
  return (
    <>
      <p className="mb-3 text-body-regular">
        <Link href="/app/settings" className="text-button-ghost-foreground hover:underline">Settings</Link>
      </p>
      <PageHeader
        title="Staff access"
        description="What Reviewers and Staff may do in each module: No access hides it, View opens it read-only, Edit works as before. Set the defaults per role, then change single modules or the clients for one person. Client contacts are not affected; their access is set per business under Contacts."
      />
      <Suspense fallback={<Skeleton rows={10} />}>
        <Access />
      </Suspense>
    </>
  );
}

const roleLabel: Record<string, string> = { reviewer: "Reviewer", staff: "Staff" };

async function Access() {
  await requireOwner();
  const supabase = await supabaseServer();
  const results = await Promise.all([
    supabase.from("staff_role_access").select("role, module, level"),
    supabase.from("staff_module_access").select("user_id, module, level"),
    supabase.from("staff_profiles").select("user_id, full_name, role, active, client_scope").neq("role", "owner").order("active", { ascending: false }).order("full_name"),
  ]);
  const failed = results.find((r) => r.error)?.error;
  if (failed) {
    return (
      <Notice tone="blocked">
        <p className="text-body-medium">Staff access could not be loaded.</p>
        <p className="mt-1 text-text-secondary">{failed.message}{failed.code === "42P01" || failed.code === "PGRST205" || failed.code === "42703" ? " Apply the pending migration 20270123000001_staff_module_access.sql." : ""}</p>
      </Notice>
    );
  }
  const [{ data: roleRows }, { data: ownRows }, { data: people }] = results;

  const defaults = (role: string) => {
    const out = Object.fromEntries(MODULE_KEYS.map((k) => [k, defaultLevel(k)])) as Record<ModuleKey, AccessLevel>;
    for (const r of roleRows ?? []) if (r.role === role && isModuleKey(r.module) && isLevel(r.level)) out[r.module] = r.level;
    return out;
  };
  const reviewer = defaults("reviewer");
  const staff = defaults("staff");
  const ownOf = (user: string) => {
    const out = Object.fromEntries(MODULE_KEYS.map((k) => [k, null])) as Record<ModuleKey, AccessLevel | null>;
    for (const r of ownRows ?? []) if (r.user_id === user && isModuleKey(r.module) && isLevel(r.level)) out[r.module] = r.level;
    return out;
  };

  return (
    <div className="space-y-6">
      <Card title="Role defaults" actions={<span className="text-caption-1-regular text-text-tertiary">Everyone in the role, unless set for them below</span>}>
        <RoleDefaultsForm reviewer={reviewer} staff={staff} />
      </Card>

      <Card title="People">
        <p className="mb-4 text-body-regular text-text-secondary">
          Open a person to choose which clients they work on and to give them a level other than their role&apos;s. For someone whose job is to scan and attach the papers of every client, use <span className="text-body-medium text-text-primary">Scanner: attach files for all clients</span>.
        </p>
        {(people ?? []).length === 0 ? (
          <p className="text-body-regular text-text-secondary">No Reviewers or Staff yet. Add them on the <Link href="/app/staff" className="text-button-ghost-foreground hover:underline">Staff</Link> page.</p>
        ) : (
          <ul className="divide-y divide-separator-border">
            {(people ?? []).map((p) => {
              const own = ownOf(p.user_id);
              const roleDefaults = p.role === "reviewer" ? reviewer : staff;
              const set = MODULE_KEYS.filter((k) => own[k] !== null);
              const scope = (p.client_scope === "all" ? "all" : "assigned") as ClientScope;
              return (
                <li key={p.user_id}>
                  <details className="group py-3">
                    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-2 py-1.5 outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring">
                      <span className="text-body-medium text-text-primary">{p.full_name}</span>
                      <span className="text-caption-1-regular text-text-tertiary">{roleLabel[p.role] ?? p.role}</span>
                      {!p.active && <Badge>Inactive</Badge>}
                      <span className="ms-auto flex flex-wrap items-center gap-2">
                        {scope === "all" && <Badge tone="progress">{SCOPE_LABEL.all}</Badge>}
                        {set.length === 0 ? (
                          <Badge>Role defaults</Badge>
                        ) : (
                          <Badge tone="waiting">
                            {set.length} module{set.length === 1 ? "" : "s"} set
                          </Badge>
                        )}
                      </span>
                    </summary>
                    <div className="mt-3 px-2">
                      {set.length > 0 && (
                        <p className="mb-3 text-caption-1-regular text-text-tertiary">
                          Set for {p.full_name}: {set.map((k) => `${moduleLabel(k)}: ${LEVEL_LABEL[own[k]!]}`).join(" · ")}
                        </p>
                      )}
                      <PersonAccessForm userId={p.user_id} name={p.full_name} scope={scope} own={own} roleDefaults={roleDefaults} />
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card title="Always the Owner's">
        <p className="text-body-regular text-text-secondary">
          {OWNER_ONLY.join(", ")} stay with you whatever the levels say. Levels never let anyone approve, post, file or pay beyond their role: the final approval on returns stays with you (and the acting approver you name), reviewing with Reviewers and assigned reviewers.
        </p>
      </Card>
    </div>
  );
}

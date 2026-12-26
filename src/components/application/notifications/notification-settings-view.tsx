import { RiArrowLeftSLine, RiShieldUserLine } from "@remixicon/react";
import { LinkButton, PageHeader } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/contacts/access";
import { myRoles } from "@/lib/contacts/my-roles";
import { isDemoRequest } from "@/lib/demo/mode";
import { pushEnv } from "@/lib/env";
import { clientKindsFor, kindsFor, NOTIFICATION_GROUPS, NOTIFICATION_KINDS, type NotificationGroup } from "@/lib/notifications/kinds";
import { channelPreferences } from "@/lib/notifications/queries";
import { IDLE_MINUTES } from "@/lib/session/idle";
import { ChannelSwitches, type SwitchGroup } from "./channel-switches";
import { notificationsHref, type BellAudience } from "./paths";
import { PhoneAlerts } from "./phone-alerts";

const APP_NAME: Record<BellAudience, string> = { staff: "TalloCPA OS", client: "Tallo CPA" };

/**
 * Personal notification settings: phone alerts for this device, a switch per kind this
 * person receives and channel, and the session rule. The phone parts show only once the
 * alert keys are set (pushEnv), and never in the website's portal tour.
 */
export async function NotificationSettingsView({
  audience,
  userId,
  role,
  businesses = [],
}: {
  audience: BellAudience;
  userId: string;
  role: "owner" | "reviewer" | "staff" | null;
  /** A client contact's businesses, to say their role in each. */
  businesses?: { id: string; name: string }[];
}) {
  const push = (await isDemoRequest()) ? null : pushEnv();
  const roles = audience === "client" ? await myRoles(userId) : null;
  const mine = businesses.map((b) => ({ ...b, role: roles?.get(b.id) ?? "both" }) as const);
  const kinds = audience === "client" ? clientKindsFor(mine.length ? mine.map((b) => b.role) : ["both"]) : kindsFor(audience, role);
  const prefs = await channelPreferences(userId, kinds, push !== null);
  const groups: SwitchGroup[] = (Object.keys(NOTIFICATION_GROUPS) as NotificationGroup[])
    .map((group) => ({
      key: group,
      label: NOTIFICATION_GROUPS[group],
      kinds: kinds.filter((k) => NOTIFICATION_KINDS[k].group === group).map((k) => ({ kind: k, label: NOTIFICATION_KINDS[k].label, ...prefs[k] })),
    }))
    .filter((g) => g.kinds.length > 0);

  return (
    <>
      <PageHeader
        title="Notification settings"
        description={push ? "The bell always shows everything; choose here what also reaches your phone and your email." : "The bell always shows everything; these switches only control email."}
        actions={
          <LinkButton href={notificationsHref(audience)} variant="secondary" size="sm">
            <RiArrowLeftSLine aria-hidden className="size-[18px] rtl:-scale-x-100" />
            Notifications
          </LinkButton>
        }
      />
      <div className="flex flex-col gap-4">
        {push && <PhoneAlerts audience={audience} appName={APP_NAME[audience]} publicKey={push.publicKey} />}
        {mine.length > 0 && (
          <section aria-labelledby="my-role" className="rounded-3xl border border-border-button-default bg-background-primary-default p-5 sm:p-6">
            <h2 id="my-role" className="text-headline-medium text-text-primary">
              Your role
            </h2>
            <ul className="mt-1 flex flex-col gap-1 text-body-regular text-text-secondary">
              {mine.map((b) => (
                <li key={b.id}>
                  {b.name}: <span className="text-body-medium text-text-primary">{ROLE_LABEL[b.role]}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-caption-1-regular text-text-tertiary">
              The approver gets the return, billing and payment notifications; the maker gets the document requests. Tell us if this should change.
            </p>
          </section>
        )}
        <ChannelSwitches groups={groups} channels={push ? ["phone", "email"] : ["email"]} />
        <section aria-labelledby="session-rule" className="flex items-start gap-3 rounded-3xl border border-border-button-default bg-background-primary-default p-5 sm:p-6">
          <RiShieldUserLine aria-hidden className="mt-0.5 size-5 shrink-0 text-foreground-icon-secondary" />
          <div className="flex flex-col gap-1">
            <h2 id="session-rule" className="text-headline-medium text-text-primary">
              Signing out
            </h2>
            <p className="text-body-regular text-text-secondary">
              For security you are signed out after {IDLE_MINUTES[audience]} minutes without activity. You get a one-minute warning first.
              {push && " Phone alerts keep coming while you are signed out."}
            </p>
          </div>
        </section>
      </div>
    </>
  );
}

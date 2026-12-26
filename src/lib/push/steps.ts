/**
 * How to turn phone alerts on, in the words the app's screens use. Shown on the
 * notification settings page and the client's Onboarding tab, and copied into the group
 * chat by staff. If a button is renamed, rename it here (and in the client's PDF manual).
 */
export interface PhoneSteps {
  phone: string;
  steps: string[];
}

const last = ["Tap the bell, then the gear icon.", "Tap Turn on phone alerts, then Allow."];

export function phoneSteps(appName: string, address = "app.tallocpa.com"): PhoneSteps[] {
  return [
    {
      phone: "iPhone or iPad",
      steps: [
        `Open ${address} in Safari and sign in.`,
        "Tap the Share button, then Add to Home Screen, then Add.",
        `Close Safari. Open ${appName} from its new icon and sign in there.`,
        ...last,
      ],
    },
    {
      phone: "Android",
      steps: [
        `Open ${address} in Chrome and sign in.`,
        "Tap Install app. If you do not see it, tap the three dots at the top, then Add to Home screen.",
        `Open ${appName} from its new icon.`,
        ...last,
      ],
    },
  ];
}

/** iPhones older than this cannot get alerts from an app added to the Home Screen. */
export const IPHONE_NOTE = "An iPhone needs iOS 16.4 or later. To check, open Settings, General, About.";

/** The message staff paste in the client's group chat. */
export function alertMessage(clientName: string): string {
  const parts = phoneSteps("Tallo CPA").map((p) => `${p.phone}\n${p.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}`);
  return `${clientName}: get Tallo CPA alerts on your phone, so you know at once when something needs you.\n\n${parts.join("\n\n")}\n\n${IPHONE_NOTE}`;
}

/**
 * Connecting the client's email, in the browser only. Both ways give the page a read-only
 * token that lasts about an hour and is kept in memory: it is never saved, never put in a
 * cookie, and never sent to the app's server. No refresh token is asked for, so the page
 * cannot read the mailbox after it is closed.
 *
 *   Google     Google Identity Services' token model (scope gmail.readonly).
 *   Microsoft  authorization code with PKCE for a single-page app (scope Mail.Read). The code
 *              comes back in the address fragment, which browsers do not send to servers, on
 *              public/email-finder-return.html.
 */
import type { Provider } from "./classify";

export interface MailConnection {
  provider: Provider;
  token: string;
  /** Ends the permission now (Google) or forgets it (Microsoft). */
  end: () => void;
}

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const OUTLOOK_SCOPE = "https://graph.microsoft.com/Mail.Read";
export const RETURN_PATH = "/email-finder-return.html";
export const RETURN_CHANNEL = "email-finder";

interface TokenResponse {
  access_token?: string;
  scope?: string;
  error?: string;
}
interface GoogleOauth2 {
  initTokenClient(c: {
    client_id: string;
    scope: string;
    include_granted_scopes: boolean;
    callback: (r: TokenResponse) => void;
    error_callback: (e: { type: string }) => void;
  }): { requestAccessToken: () => void };
  revoke(token: string, done: () => void): void;
}
declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GoogleOauth2 } };
  }
}

let script: Promise<void> | null = null;
/** Google's own sign-in script; load it before the button is pressed, or the browser blocks the window. */
export function loadGoogle(): Promise<void> {
  script ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      script = null;
      s.remove();
      reject(new Error("Google's sign-in could not load. Check your connection and try again."));
    };
    document.head.append(s);
  });
  return script;
}

const CLOSED = "The sign-in window was closed, so nothing was connected.";
const BLOCKED = "Your browser blocked the sign-in window. Allow pop-ups for this page and try again.";

export function connectGoogle(clientId: string): Promise<MailConnection> {
  return new Promise((resolve, reject) => {
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) return reject(new Error("Google's sign-in is still loading. Try again in a moment."));
    oauth2
      .initTokenClient({
        client_id: clientId,
        scope: GMAIL_SCOPE,
        include_granted_scopes: false,
        callback: (r) => {
          if (r.error || !r.access_token) return reject(new Error(r.error === "access_denied" ? "You did not allow it, so nothing was connected." : "Google did not connect your email. Please try again."));
          if (!(r.scope ?? "").split(" ").includes(GMAIL_SCOPE)) return reject(new Error("Google connected without the permission to read email. Try again and tick the box that allows it."));
          const token = r.access_token;
          resolve({ provider: "google", token, end: () => oauth2.revoke(token, () => {}) });
        },
        error_callback: (e) => reject(new Error(e.type === "popup_failed_to_open" ? BLOCKED : CLOSED)),
      })
      .requestAccessToken();
  });
}

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));

export function microsoftAuthUrl(clientId: string, redirectUri: string, state: string, challenge: string): string {
  const u = new URL("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
  u.search = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    response_mode: "fragment",
    scope: OUTLOOK_SCOPE,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return u.toString();
}

export async function connectMicrosoft(clientId: string): Promise<MailConnection> {
  // The window opens in the click itself; browsers block one opened after a wait.
  const win = window.open("about:blank", "_blank", "popup,width=520,height=680");
  if (!win) throw new Error(BLOCKED);
  const state = random();
  const verifier = random();
  const redirectUri = `${window.location.origin}${RETURN_PATH}`;
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));

  const code = await new Promise<string>((resolve, reject) => {
    const channel = new BroadcastChannel(RETURN_CHANNEL);
    const finish = (act: () => void) => {
      clearTimeout(timer);
      channel.close();
      act();
    };
    // Microsoft's page may cut the link to the window it opened in, so a closed window cannot be seen: wait five minutes at most.
    const timer = setTimeout(() => finish(() => reject(new Error(CLOSED))), 5 * 60_000);
    channel.onmessage = (e: MessageEvent<unknown>) => {
      const p = new URLSearchParams(typeof e.data === "string" ? e.data : "");
      if (p.get("state") !== state) return;
      const got = p.get("code");
      finish(() =>
        got
          ? resolve(got)
          : reject(new Error(/consent|approval|AADSTS65001|AADSTS90094/i.test(`${p.get("error")} ${p.get("error_description")}`) ? "Your company's Microsoft account needs its administrator to allow this. You can still upload the files here." : "Microsoft did not connect your email. Please try again.")),
      );
    };
    win.location.href = microsoftAuthUrl(clientId, redirectUri, state, challenge);
  });

  const res = await fetch("https://login.microsoftonline.com/common/oauth2/v2.0/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, scope: OUTLOOK_SCOPE, code, redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: verifier }),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string };
  if (!res.ok || !body.access_token) throw new Error("Microsoft did not connect your email. Please try again.");
  return { provider: "microsoft", token: body.access_token, end: () => {} };
}

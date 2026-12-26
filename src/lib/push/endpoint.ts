/**
 * The push services of the browser makers: Chrome and Android (Google), Safari and
 * iPhone (Apple), Firefox (Mozilla), Edge (Microsoft). A device gives us its address and
 * the server posts to it, so any other host is refused (no server-side requests to
 * wherever a visitor likes). Keep in step with the check on public.push_subscriptions.
 */
const HOSTS = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];

export function isPushEndpoint(value: string): boolean {
  if (value.length > 2048) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === "https:" && url.port === "" && url.username === "" && url.password === "" && HOSTS.some((h) => h.test(url.hostname));
}

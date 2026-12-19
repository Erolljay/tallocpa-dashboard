/**
 * The client portal's demo mode, for the website's portal tour.
 *
 * Visiting /demo sets DEMO_COOKIE and opens /portal. While the cookie is set, the
 * proxy marks every /portal request with DEMO_HEADER, refuses any request that would
 * change something, and skips sign-in. supabaseServer() then answers from the
 * sample business in ./sample.ts, never from the database. /demo/exit clears it.
 *
 * The header only ever selects sample data, so a request that forges it can see the
 * sample business and nothing else.
 */
export const DEMO_COOKIE = "tallo_demo";
export const DEMO_HEADER = "x-tallo-demo";
/** How long the demo stays on in a browser: two hours. */
export const DEMO_COOKIE_MAX_AGE = 60 * 60 * 2;

/** Paths that run on sample data while the demo cookie is set. */
export const isDemoPath = (path: string) => path === "/portal" || path.startsWith("/portal/");

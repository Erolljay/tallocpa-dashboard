import "server-only";
import { headers } from "next/headers";
import { DEMO_HEADER } from "./constants";

/** True when the proxy marked this request as the portal demo (see ./constants.ts). */
export async function isDemoRequest(): Promise<boolean> {
  return (await headers()).get(DEMO_HEADER) === "1";
}

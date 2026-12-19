import "server-only";
import { connection } from "next/server";
import { manilaToday } from "@/lib/filings/run";
import { createFakeSupabase } from "./fake-supabase";
import { DEMO_USER, demoData } from "./sample";

/** The portal demo's stand-in for the Supabase client: the sample business only, no database. */
export async function demoSupabase() {
  // The sample dates follow today, so this renders per request.
  await connection();
  const { tables, rpcs } = demoData(manilaToday());
  return createFakeSupabase(tables, rpcs, DEMO_USER);
}

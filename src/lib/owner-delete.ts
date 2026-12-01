import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type StoredFile = { bucket: string; path: string };

/**
 * After an Owner delete (delete_client, delete_filing, delete_registration_case), removes
 * the storage objects of the rows it removed. Best effort: the rows are already gone, so
 * a file left behind only takes space. Call only after requireOwner().
 */
export async function removeStoredFiles(files: StoredFile[] | null | undefined) {
  if (!files?.length) return;
  const byBucket = new Map<string, string[]>();
  for (const f of files) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.path]);
  try {
    const admin = supabaseAdmin();
    for (const [bucket, paths] of byBucket) {
      for (let i = 0; i < paths.length; i += 100) await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
    }
  } catch (e) {
    console.error("Owner delete: could not remove stored files", e);
  }
}

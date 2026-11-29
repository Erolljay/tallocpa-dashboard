import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Lockup } from "@/components/brand/lockup";
import { Skeleton } from "@/components/ui";
import { LinkUpload } from "@/components/upload-link/link-upload";
import { monthChoices } from "@/lib/documents/cutoff";
import { manilaToday } from "@/lib/filings/run";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { isLinkToken } from "@/lib/upload-links/shared";

export const metadata: Metadata = { title: "Send documents · Tallo CPA", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * A client's upload link (migration 20270112000001): staff pin it in the client's
 * Viber or Messenger group; whoever taps it sends photos or PDFs to that client's
 * Inbox without signing in. It shows only the client's name.
 */
export default function UploadLinkPage(props: PageProps<"/u/[token]">) {
  return (
    <main className="flex flex-1 justify-center bg-background-full px-4 py-8 sm:py-10">
      <div className="w-full max-w-lg space-y-6">
        <Lockup />
        <Suspense fallback={<Skeleton rows={5} />}>
          <Upload params={props.params} />
        </Suspense>
      </div>
    </main>
  );
}

async function Upload({ params }: Pick<PageProps<"/u/[token]">, "params">) {
  const { token } = await params;
  if (!isLinkToken(token)) notFound();
  // The secret key reads past RLS: the token is the permission, checked in the database.
  const { data } = await supabaseAdmin().rpc("upload_link_client", { p_token: token });
  const client = ((data ?? []) as { client_id: string; name: string; open_month: string }[])[0];
  if (!client) {
    return (
      <section className="rounded-3xl border border-border-button-default bg-background-primary-default p-6">
        <h1 className="text-title-2-medium text-text-primary">This link no longer works</h1>
        <p className="mt-2 text-body-regular text-text-secondary">Please ask Tallo CPA in your group chat for the new upload link.</p>
      </section>
    );
  }
  const openMonth = String(client.open_month).slice(0, 10);
  const months = monthChoices(manilaToday(), 6);
  return <LinkUpload token={token} clientName={client.name} openMonth={openMonth} months={months.includes(openMonth) ? months : [openMonth, ...months]} />;
}

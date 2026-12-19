import { RiExternalLinkLine } from "@remixicon/react";
import { ButtonLink } from "@/components/base/buttons/button";
import { H2, PageIntro, QuoteBand, Section } from "@/components/site/blocks";
import { getSiteBrand } from "@/lib/site/brand";
import { PORTAL_TOUR } from "@/lib/site/content";
import { pageMetadata } from "@/lib/site/metadata";

/* Primary search phrase: "accounting client portal Philippines". */
export const metadata = pageMetadata({
  title: "Client Portal Tour | Tallo CPA",
  description: "See the Tallo CPA client portal: upload documents, approve returns, pay statements and get your books and BIR forms, shown here with a sample business.",
  path: "/client-portal",
});

/** The demo frame's name: each screen's link opens in it (no script needed). */
const FRAME = "portal-demo";

/*
 * The real portal, running in demo mode on a made-up business (src/lib/demo). No
 * client's data is ever shown here. OWNER REVIEW: the captions in PORTAL_TOUR.
 */
export default async function ClientPortalPage() {
  const brand = await getSiteBrand();
  return (
    <>
      <PageIntro
        title="Your client portal"
        lede="Once you are our client, this is what you see. It is the real portal, shown here with a made-up business and sample figures."
        crumbs={[
          { name: "Home", path: "/" },
          { name: "Client portal", path: "/client-portal" },
        ]}
      />

      <Section labelledBy="tour">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-10">
          {/* The phone: the portal itself, in demo mode. */}
          <div className="flex flex-col items-center gap-4 lg:col-span-5">
            <div className="w-full max-w-[380px] rounded-[2.5rem] border border-border-button-default bg-background-secondary-default p-3 shadow-lg">
              <iframe
                name={FRAME}
                src="/demo"
                title="The Tallo CPA client portal, with a sample business"
                className="h-[720px] w-full rounded-[2rem] border border-separator-border bg-background-full"
                loading="lazy"
              />
            </div>
            <p className="max-w-[380px] text-center text-caption-1-regular text-text-secondary">Sample business, sample figures. Nothing you do in the demo is saved.</p>
          </div>

          {/* The screens, in the order a client meets them. */}
          <div className="flex flex-col gap-8 lg:col-span-7">
            <h2 id="tour" className={H2}>
              What you will see
            </h2>
            <ol className="flex flex-col border-t border-separator-border">
              {PORTAL_TOUR.map((s, i) => (
                <li key={s.href} className="flex flex-col gap-2 border-b border-separator-border py-6">
                  <h3 className="text-title-3-semibold text-text-primary">
                    {i + 1}. {s.title}
                  </h3>
                  <p className="text-body-regular text-text-secondary">{s.body}</p>
                  <a
                    href={s.href}
                    target={FRAME}
                    className="w-fit rounded-sm text-body-medium text-button-ghost-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                  >
                    Show {s.title} in the demo
                  </a>
                </li>
              ))}
            </ol>
            <div>
              <ButtonLink href="/demo" variant="secondary" leadingIcon={RiExternalLinkLine} className="h-12 px-5" target="_blank">
                Open the demo full screen
              </ButtonLink>
            </div>
          </div>
        </div>
      </Section>

      <QuoteBand brand={brand} />
    </>
  );
}

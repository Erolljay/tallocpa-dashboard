import { ButtonLink } from "@/components/base/buttons/button";
import { H2, PageIntro, QuoteBand, Section, TextLink } from "@/components/site/blocks";
import { getSiteBrand } from "@/lib/site/brand";
import { AI_SPLIT } from "@/lib/site/content";
import { pageMetadata } from "@/lib/site/metadata";
import { cx } from "@/utils/cx";

/* Primary search phrase: "AI-native accounting firm Philippines". */
export const metadata = pageMetadata({
  title: "How We Use AI | Tallo CPA",
  description: "Tallo CPA is an AI-native accounting firm: AI reads and checks your documents, people review the work, and a CPA gives the final approval on every return.",
  path: "/ai",
});

/*
 * OWNER REVIEW: public advertising by a CPA in public practice (BOA Res. No. 126-08,
 * Code of Ethics R115.2) and a transparency notice on AI (NPC Advisory No. 2024-04).
 * Every line states what TalloCPA OS does today; no claims of speed, accuracy or
 * comparison with other firms.
 */
const NEVER = [
  "File, pay, approve or sign anything for you.",
  "Type a tax due, a deadline or a total. Those come from tested calculations.",
  "Post or change an entry in your books.",
  "Send you a message without a person approving it.",
];

export default async function AiPage() {
  const brand = await getSiteBrand();
  return (
    <>
      <PageIntro
        title="How we use AI"
        lede="We are an AI-native accounting firm. AI does the first pass on your documents; people review the work, and a CPA gives the final approval on every return."
        crumbs={[
          { name: "Home", path: "/" },
          { name: "How we use AI", path: "/ai" },
        ]}
      />

      {/* The split, step by step: what AI does beside what people do. */}
      <Section labelledBy="split">
        <div className="flex flex-col gap-10">
          <h2 id="split" className={H2}>
            What AI does, and what people do
          </h2>
          <div className="flex flex-col border-t border-separator-border">
            <div className="grid grid-cols-1 gap-2 border-b border-separator-border py-4 max-md:hidden md:grid-cols-[minmax(0,2fr)_minmax(0,4fr)_minmax(0,4fr)] md:gap-8" aria-hidden>
              <span className="text-body-2-semibold text-text-secondary">Step</span>
              <span className="text-body-2-semibold text-text-secondary">AI</span>
              <span className="text-body-2-semibold text-text-secondary">People</span>
            </div>
            <dl>
              {AI_SPLIT.map((r) => (
                <div key={r.step} className="grid grid-cols-1 gap-3 border-b border-separator-border py-6 md:grid-cols-[minmax(0,2fr)_minmax(0,4fr)_minmax(0,4fr)] md:gap-8">
                  <dt className="text-title-3-semibold text-text-primary">{r.step}</dt>
                  <dd className="text-body-regular text-text-secondary">
                    <span className="text-body-semibold text-text-primary md:sr-only">AI: </span>
                    {r.ai}
                  </dd>
                  <dd className="text-body-regular text-text-secondary">
                    <span className="text-body-semibold text-text-primary md:sr-only">People: </span>
                    {r.people}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </Section>

      {/* Limits: what AI never does. */}
      <Section labelledBy="never" tone="wash">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-8">
          <h2 id="never" className={cx(H2, "lg:col-span-4")}>
            What AI never does
          </h2>
          <ul className="flex flex-col border-t border-separator-border lg:col-span-8">
            {NEVER.map((n) => (
              <li key={n} className="border-b border-separator-border py-5 text-title-3-regular text-text-primary">
                {n}
              </li>
            ))}
          </ul>
        </div>
      </Section>

      {/* Data: how records are handled, and the client's choices. */}
      <Section labelledBy="data">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-8">
          <h2 id="data" className={cx(H2, "lg:col-span-4")}>
            Your records
          </h2>
          <div className="flex flex-col gap-4 text-body-regular text-text-secondary lg:col-span-8">
            <p>
              Your documents are kept in private storage, and you see your own business only. The OCR and AI services that read them act only on our
              instructions, to do your work, under the Data Privacy Act of 2012 (Republic Act No. 10173).
            </p>
            <p>
              You may ask that a person, not AI, reads your documents, or ask us to explain and review any result an AI tool flagged. Our{" "}
              <TextLink href="/privacy">privacy notice</TextLink> says how.
            </p>
            <div className="mt-2 flex flex-wrap gap-3">
              <ButtonLink href="/how-we-work" variant="secondary" className="h-12 px-5">
                How we work each month
              </ButtonLink>
              <ButtonLink href="/faq" variant="secondary" className="h-12 px-5">
                Questions about AI
              </ButtonLink>
            </div>
          </div>
        </div>
      </Section>

      <QuoteBand brand={brand} />
    </>
  );
}

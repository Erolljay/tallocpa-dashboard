import { ButtonLink } from "@/components/base/buttons/button";
import { AiHandoff, AiNever, AiSwimlane } from "@/components/site/ai-diagrams";
import { H2, PageIntro, QuoteBand, Section, SectionHeading, TextLink } from "@/components/site/blocks";
import { getSiteBrand } from "@/lib/site/brand";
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

      {/* The month as a swimlane: who does each step, in order. */}
      <Section labelledBy="flow">
        <div className="flex flex-col gap-10">
          <SectionHeading
            id="flow"
            title="How a month of your work moves"
            lede="Every step sits in the lane of whoever does it. AI reads and checks; people decide; nothing is filed until you and a CPA approve."
          />
          <AiSwimlane />
        </div>
      </Section>

      {/* The split: AI's first pass, then the person who decides. */}
      <Section labelledBy="split" tone="wash">
        <div className="flex flex-col gap-10">
          <SectionHeading id="split" title="What AI does, and what people do" />
          <AiHandoff />
        </div>
      </Section>

      {/* Limits: what AI never does. */}
      <Section labelledBy="never">
        <div className="flex flex-col gap-10">
          <SectionHeading id="never" title="What AI never does" />
          <AiNever items={NEVER} />
        </div>
      </Section>

      {/* Data: how records are handled, and the client's choices. */}
      <Section labelledBy="data" tone="wash">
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
              Each AI tool has one narrow job, and every step it takes is logged under its own name, so we can always show who did what.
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
              <ButtonLink href="/services/business-process-automation" variant="secondary" className="h-12 px-5">
                Business process automation for your team
              </ButtonLink>
            </div>
          </div>
        </div>
      </Section>

      <QuoteBand brand={brand} />
    </>
  );
}

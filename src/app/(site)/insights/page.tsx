import { PageIntro, QuoteBand, Section } from "@/components/site/blocks";
import { INSIGHTS_NAME, INSIGHTS_TAGLINE, PostList, TagNav } from "@/components/site/insights";
import { getSiteBrand } from "@/lib/site/brand";
import { getPosts, getTags } from "@/lib/site/insights/posts";
import { pageMetadata } from "@/lib/site/metadata";

/* Primary search phrase: "BIR tax updates Philippines". */
export const metadata = pageMetadata({
  title: "Insights: The Bit and Credit | Tallo CPA",
  description: "Tax and compliance updates from Tallo CPA in plain English: BIR, SEC, payroll and more, each with the issuance it comes from.",
  path: "/insights",
  image: { path: "/insights/card", alt: "The Bit and Credit: tax and compliance updates from Tallo CPA" },
});

export default async function InsightsPage() {
  const [brand, posts, tags] = await Promise.all([getSiteBrand(), getPosts(), getTags()]);
  return (
    <>
      <PageIntro
        title={INSIGHTS_NAME}
        lede={`${INSIGHTS_TAGLINE} Tax and compliance updates from ${brand.displayName}, written in plain English for businesses in Iloilo and across the Philippines.`}
        crumbs={[
          { name: "Home", path: "/" },
          { name: "Insights", path: "/insights" },
        ]}
      />
      <Section labelledBy="posts">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-8">
          <div className="flex flex-col gap-6 lg:col-span-4">
            <h2 id="posts" className="text-title-1-semibold text-text-primary">
              Latest posts
            </h2>
            <TagNav tags={tags} />
          </div>
          <div className="lg:col-span-8">
            <PostList posts={posts} headingLevel={3} />
          </div>
        </div>
      </Section>
      <QuoteBand brand={brand} />
    </>
  );
}

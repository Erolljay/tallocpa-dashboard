import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageIntro, QuoteBand, Section } from "@/components/site/blocks";
import { INSIGHTS_NAME, PostList, TagNav } from "@/components/site/insights";
import { getSiteBrand } from "@/lib/site/brand";
import { getPostsByTag, getTags } from "@/lib/site/insights/posts";
import { pageMetadata } from "@/lib/site/metadata";

/** Before the first post there are no topics; one placeholder keeps the build valid and answers 404. */
export async function generateStaticParams() {
  const tags = await getTags();
  return tags.length ? tags.map((t) => ({ tag: t.slug })) : [{ tag: "no-topics-yet" }];
}

export async function generateMetadata(props: PageProps<"/insights/tags/[tag]">): Promise<Metadata> {
  const { tag } = await props.params;
  const found = await getPostsByTag(tag);
  if (!found) return {};
  const long = `${found.tag.label} updates: ${INSIGHTS_NAME} | Tallo CPA`;
  return pageMetadata({
    title: long.length <= 60 ? long : `${found.tag.label} updates | Tallo CPA`,
    description: `Posts on ${found.tag.label} from Tallo CPA's Insights, each with the source and the issuance it comes from.`,
    path: `/insights/tags/${found.tag.slug}`,
    image: { path: "/insights/card", alt: `${INSIGHTS_NAME}: tax and compliance updates from Tallo CPA` },
    /* A topic that holds only sample or draft posts stays out of search engines. */
    noindex: found.posts.every((p) => p.sample || p.draft),
  });
}

/* params are URL data: the page streams behind a quiet placeholder (every tag is prerendered at build). */
export default function TagPage(props: PageProps<"/insights/tags/[tag]">) {
  return (
    <Suspense fallback={<div className="min-h-[60vh]" aria-busy="true" />}>
      <Tag params={props.params} />
    </Suspense>
  );
}

async function Tag({ params }: { params: Promise<{ tag: string }> }) {
  const { tag } = await params;
  const [found, tags, brand] = await Promise.all([getPostsByTag(tag), getTags(), getSiteBrand()]);
  if (!found) notFound();
  return (
    <>
      <PageIntro
        title={found.tag.label}
        lede={`Posts on ${found.tag.label} from ${INSIGHTS_NAME}, newest first.`}
        crumbs={[
          { name: "Home", path: "/" },
          { name: "Insights", path: "/insights" },
          { name: found.tag.label, path: `/insights/tags/${found.tag.slug}` },
        ]}
      />
      <Section labelledBy="posts">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-8">
          <div className="flex flex-col gap-6 lg:col-span-4">
            <h2 id="posts" className="text-title-1-semibold text-text-primary">
              {found.posts.length === 1 ? "1 post" : `${found.posts.length} posts`}
            </h2>
            <TagNav tags={tags} current={found.tag.slug} />
          </div>
          <div className="lg:col-span-8">
            <PostList posts={found.posts} headingLevel={3} />
          </div>
        </div>
      </Section>
      <QuoteBand brand={brand} />
    </>
  );
}

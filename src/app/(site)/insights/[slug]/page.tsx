import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RiExternalLinkLine, RiFilePdf2Line } from "@remixicon/react";
import { Chip } from "@/components/base/badges/chip";
import { ButtonLink } from "@/components/base/buttons/button";
import { PageIntro, QuoteBand, Section, TextLink } from "@/components/site/blocks";
import { JsonLd } from "@/components/site/json-ld";
import { PostBody, PostPicture, TagLink, postImage } from "@/components/site/insights";
import { getSiteBrand } from "@/lib/site/brand";
import { formatPostDate } from "@/lib/site/insights/markdown";
import { getPost, getPosts } from "@/lib/site/insights/posts";
import { pageMetadata } from "@/lib/site/metadata";
import { blogPostingLd } from "@/lib/site/structured-data";

/** Before the first post there is nothing to prerender; one placeholder keeps the build valid and answers 404. */
const NO_POSTS_YET = "no-posts-yet";

export async function generateStaticParams() {
  const posts = await getPosts();
  return posts.length ? posts.map((p) => ({ slug: p.slug })) : [{ slug: NO_POSTS_YET }];
}

export async function generateMetadata(props: PageProps<"/insights/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  const post = await getPost(slug);
  if (!post) return {};
  const withBrand = `${post.title} | Tallo CPA`;
  return pageMetadata({
    title: withBrand.length <= 60 ? withBrand : post.title,
    description: post.summary.length <= 155 ? post.summary : `${post.summary.slice(0, 152).trimEnd()}...`,
    path: `/insights/${post.slug}`,
    article: { publishedTime: post.date, tags: post.tags },
    image: { path: postImage(post).src, alt: post.imageAlt ?? `${post.title}: The Bit and Credit, Tallo CPA` },
    /* Sample and draft posts stay out of search engines. */
    noindex: post.sample || post.draft,
  });
}

/* params are URL data: the page streams behind a quiet placeholder (every post is prerendered at build). */
export default function InsightPostPage(props: PageProps<"/insights/[slug]">) {
  return (
    <Suspense fallback={<div className="min-h-[60vh]" aria-busy="true" />}>
      <InsightPost params={props.params} />
    </Suspense>
  );
}

async function InsightPost({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [post, brand] = await Promise.all([getPost(slug), getSiteBrand()]);
  if (!post) notFound();
  const hasSource = Boolean(post.source) || post.issuances.length > 0;
  const hasIssuance = Boolean(post.issuancePdf || post.officialUrl) || post.fullText.length > 0;
  const issuanceTitle = post.fullTextTitle ?? (post.fullText.length > 0 ? "Full text of the issuance" : "The issuance");

  return (
    <>
      {!post.sample && !post.draft && <JsonLd data={blogPostingLd({ ...post, image: postImage(post).src })} />}
      <PageIntro
        title={post.title}
        lede={post.summary}
        crumbs={[
          { name: "Home", path: "/" },
          { name: "Insights", path: "/insights" },
          { name: post.title, path: `/insights/${post.slug}` },
        ]}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <p className="text-body-medium text-accent-200">
            <time dateTime={post.date}>{formatPostDate(post.date)}</time>
          </p>
          <ul className="flex flex-wrap gap-2" aria-label="Topics">
            {post.tags.map((t) => (
              <li key={t}>
                <TagLink label={t} onNavy />
              </li>
            ))}
          </ul>
        </div>
      </PageIntro>

      <Section>
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-8">
          <article className="flex min-w-0 flex-col gap-8 lg:col-span-8">
            <PostPicture post={post} priority />
            {(post.sample || post.draft) && (
              <p className="flex flex-wrap items-center gap-2 rounded-3xl border border-border-button-default p-4 text-body-regular text-text-secondary">
                <Chip variant="caption" color={post.sample ? "yellow" : "orange"}>
                  {post.sample ? "Sample post" : "Draft"}
                </Chip>
                {post.sample
                  ? "This is placeholder text that shows how a post looks. It is not tax advice."
                  : "This draft shows on preview links only, not on tallocpa.com."}
              </p>
            )}
            <PostBody blocks={post.blocks} />
            {hasIssuance && (
              <section aria-labelledby="issuance" className="flex flex-col gap-5 rounded-3xl border border-border-button-default p-5 md:p-8">
                <h2 id="issuance" className="text-title-1-semibold text-text-primary">
                  {issuanceTitle}
                </h2>
                {(post.issuancePdf || post.officialUrl) && (
                  <div className="flex flex-wrap gap-3">
                    {post.issuancePdf && (
                      <ButtonLink href={post.issuancePdf} download leadingIcon={RiFilePdf2Line} className="h-11 px-4">
                        Download the PDF
                      </ButtonLink>
                    )}
                    {post.officialUrl && (
                      <ButtonLink href={post.officialUrl} rel="noopener" target="_blank" variant="secondary" trailingIcon={RiExternalLinkLine} className="h-11 px-4">
                        Official source
                      </ButtonLink>
                    )}
                  </div>
                )}
                {post.issuancePdf && (
                  /* The PDF in the page on larger screens; phones open it from the button above. */
                  <object data={post.issuancePdf} type="application/pdf" aria-label={issuanceTitle} className="hidden h-[80vh] w-full rounded-xl border border-border-button-default md:block">
                    <p className="p-4 text-body-regular text-text-secondary">{"This browser can't show the PDF here. Use Download the PDF above."}</p>
                  </object>
                )}
                {post.fullText.length > 0 && <PostBody blocks={post.fullText} compact />}
              </section>
            )}
            <p className="max-w-[68ch] border-t border-separator-border pt-6 text-body-2-regular text-text-secondary">
              General information, not advice for your particular case. For your own situation, talk to us first.{" "}
              <TextLink href="/insights">All posts</TextLink>
            </p>
          </article>

          {hasSource && (
            <aside aria-label="Source and issuances" className="flex flex-col gap-8 lg:col-span-3 lg:col-start-10">
              {post.source && (
                <div className="flex flex-col gap-2">
                  <h2 className="text-title-3-semibold text-text-primary">Source</h2>
                  <p className="text-body-regular text-text-secondary">
                    {post.sourceUrl ? (
                      <a href={post.sourceUrl} rel="noopener" target="_blank" className="rounded-sm text-button-ghost-foreground underline decoration-1 underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-2 focus-visible:ring-border-focus-ring">
                        {post.source}
                      </a>
                    ) : (
                      post.source
                    )}
                  </p>
                  <p className="text-body-2-regular text-text-secondary">Rewritten in our own words, with our take for our clients.</p>
                </div>
              )}
              {post.issuances.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h2 className="text-title-3-semibold text-text-primary">Issuances cited</h2>
                  <ul className="flex flex-col border-t border-separator-border">
                    {post.issuances.map((i) => (
                      <li key={i} className="border-b border-separator-border py-3 text-body-regular text-text-primary">
                        {i}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </aside>
          )}
        </div>
      </Section>
      <QuoteBand brand={brand} />
    </>
  );
}

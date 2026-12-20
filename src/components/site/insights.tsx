import Link from "next/link";
import type { ReactNode } from "react";
import { Chip } from "@/components/base/badges/chip";
import { formatPostDate, tagSlug, type Block, type Inline, type Post } from "@/lib/site/insights/markdown";
import type { TagSummary } from "@/lib/site/insights/posts";
import { cx } from "@/utils/cx";
import { textLink } from "./blocks";

/** The section's own name and line, carried over from the firm's Blogger blog. */
export const INSIGHTS_NAME = "The Bit and Credit";
export const INSIGHTS_TAGLINE = "Where debit meets digital and credit finds its code.";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring";

function InlineNodes({ nodes }: { nodes: Inline[] }) {
  return nodes.map((n, i) => {
    switch (n.type) {
      case "text":
        return n.value;
      case "code":
        return (
          <code key={i} className="rounded-md bg-background-secondary-default px-1 font-mono text-body-2-regular text-text-primary">
            {n.value}
          </code>
        );
      case "strong":
        return (
          <strong key={i} className="font-semibold text-text-primary">
            <InlineNodes nodes={n.children} />
          </strong>
        );
      case "em":
        return (
          <em key={i}>
            <InlineNodes nodes={n.children} />
          </em>
        );
      case "link":
        return n.href.startsWith("https://") ? (
          <a key={i} href={n.href} rel="noopener" target="_blank" className={cx(textLink, "whitespace-normal")}>
            <InlineNodes nodes={n.children} />
          </a>
        ) : (
          <Link key={i} href={n.href} className={cx(textLink, "whitespace-normal")}>
            <InlineNodes nodes={n.children} />
          </Link>
        );
    }
  });
}

/** A post's body: the parsed Markdown as plain elements (never raw HTML). */
export function PostBody({ blocks, compact = false }: { blocks: Block[]; compact?: boolean }) {
  return (
    <div className={cx("flex max-w-[68ch] flex-col", compact ? "gap-4 text-body-regular text-text-secondary" : "gap-5 text-title-3-regular text-text-secondary")}>
      {blocks.map((b, i) => {
        switch (b.type) {
          case "heading":
            return b.level === 2 ? (
              <h2 key={i} className="mt-6 text-title-1-semibold text-text-primary first:mt-0">
                <InlineNodes nodes={b.children} />
              </h2>
            ) : (
              <h3 key={i} className="mt-4 text-title-2-semibold text-text-primary first:mt-0">
                <InlineNodes nodes={b.children} />
              </h3>
            );
          case "paragraph":
            return (
              <p key={i}>
                <InlineNodes nodes={b.children} />
              </p>
            );
          case "quote":
            return (
              <blockquote key={i} className="border-s-2 border-separator-border ps-4 text-text-primary">
                <InlineNodes nodes={b.children} />
              </blockquote>
            );
          case "list": {
            const Tag = b.ordered ? "ol" : "ul";
            return (
              <Tag key={i} className={cx("flex flex-col gap-2 ps-6", b.ordered ? "list-decimal" : "list-disc")}>
                {b.items.map((item, j) => (
                  <li key={j}>
                    <InlineNodes nodes={item} />
                  </li>
                ))}
              </Tag>
            );
          }
        }
      })}
    </div>
  );
}

/** A tag as a link to its page. */
export function TagLink({ label, active = false, onNavy = false, children }: { label: string; active?: boolean; onNavy?: boolean; children?: ReactNode }) {
  return (
    <Link
      href={`/insights/tags/${tagSlug(label)}`}
      aria-current={active ? "page" : undefined}
      className={cx(
        FOCUS,
        "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-body-2-medium",
        onNavy
          ? "border-accent-700 text-accent-200 hover:border-accent-400 hover:text-text-white"
          : active
            ? "border-accent-600 bg-accent-600 text-text-white"
            : "border-border-button-default text-text-secondary hover:border-border-button-hover hover:text-text-primary",
      )}
    >
      {label}
      {children}
    </Link>
  );
}

/** "Browse by topic": every tag in use, the current one marked. */
export function TagNav({ tags, current }: { tags: TagSummary[]; current?: string }) {
  if (tags.length === 0) return null;
  return (
    <nav aria-label="Browse by topic" className="flex flex-col gap-3">
      <p className="text-body-2-semibold text-text-primary">Browse by topic</p>
      <ul className="flex flex-wrap gap-2">
        <li>
          <Link
            href="/insights"
            aria-current={current ? undefined : "page"}
            className={cx(
              FOCUS,
              "inline-flex min-h-9 items-center rounded-full border px-3 text-body-2-medium",
              current
                ? "border-border-button-default text-text-secondary hover:border-border-button-hover hover:text-text-primary"
                : "border-accent-600 bg-accent-600 text-text-white",
            )}
          >
            All posts
          </Link>
        </li>
        {tags.map((t) => (
          <li key={t.slug}>
            <TagLink label={t.label} active={t.slug === current}>
              <span className="tabular-nums opacity-70">{t.count}</span>
            </TagLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** A post's picture: its own (public/insights/images/), or The Bit and Credit's branded card made from its title. */
export function postImage(p: Post): { src: string; alt: string } {
  return p.image ? { src: p.image, alt: p.imageAlt ?? "" } : { src: `/insights/card/${p.slug}`, alt: "" };
}

/** The picture at 1200 x 630, rounded like the site's cards. */
export function PostPicture({ post, className, priority = false }: { post: Post; className?: string; priority?: boolean }) {
  const { src, alt } = postImage(post);
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a file in public/ or the branded card route, already 1200 x 630
    <img
      src={src}
      alt={alt}
      width={1200}
      height={630}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      className={cx("aspect-[1200/630] h-auto w-full rounded-3xl border border-border-button-default bg-background-secondary-default object-cover", className)}
    />
  );
}

/** Before the first post: what the section will hold, in the site's voice. */
function EmptyInsights() {
  return (
    <div className="flex max-w-[60ch] flex-col gap-3 rounded-3xl border border-border-button-default p-6 md:p-8">
      <p className="text-title-2-semibold text-text-primary">First posts coming soon.</p>
      <p className="text-body-regular text-text-secondary">
        {"We'll post BIR, SEC, payroll and other compliance updates here, each in plain English, with what it means for your business and the issuance it comes from."}
      </p>
    </div>
  );
}

/** The posts as rows: picture, date, title, summary, tags. */
export function PostList({ posts, headingLevel = 2 }: { posts: Post[]; headingLevel?: 2 | 3 }) {
  if (posts.length === 0) return <EmptyInsights />;
  const H = headingLevel === 2 ? "h2" : "h3";
  return (
    <ul className="flex flex-col border-t border-separator-border">
      {posts.map((p) => (
        <li key={p.slug} className="grid grid-cols-1 gap-5 border-b border-separator-border py-8 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-6">
          <Link href={`/insights/${p.slug}`} tabIndex={-1} aria-hidden className="block">
            <PostPicture post={p} />
          </Link>
          <div className="flex min-w-0 flex-col gap-3">
            <p className="flex flex-wrap items-center gap-2 text-body-2-regular text-text-secondary">
              <time dateTime={p.date}>{formatPostDate(p.date)}</time>
              {p.sample && (
                <Chip variant="caption" color="yellow">
                  Sample post
                </Chip>
              )}
              {p.draft && (
                <Chip variant="caption" color="orange">
                  Draft
                </Chip>
              )}
            </p>
            <H className="text-title-2-semibold text-text-primary">
              <Link href={`/insights/${p.slug}`} className={cx(FOCUS, "rounded-md hover:underline hover:decoration-1 hover:underline-offset-4")}>
                {p.title}
              </Link>
            </H>
            <p className="text-body-regular text-text-secondary">{p.summary}</p>
            <ul className="flex flex-wrap gap-2" aria-label="Topics">
              {p.tags.map((t) => (
                <li key={t}>
                  <TagLink label={t} />
                </li>
              ))}
            </ul>
          </div>
        </li>
      ))}
    </ul>
  );
}

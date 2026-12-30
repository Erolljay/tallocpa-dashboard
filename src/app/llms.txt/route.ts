import { getSiteBrand } from "@/lib/site/brand";
import { getPosts } from "@/lib/site/insights/posts";
import { llmsText } from "@/lib/site/llms";

/** tallocpa.com/llms.txt: the firm and its public pages, in plain text for AI assistants. Sample and draft posts stay out, as in the sitemap. */
export async function GET() {
  const [brand, posts] = await Promise.all([getSiteBrand(), getPosts()]);
  return new Response(llmsText(brand, posts.filter((p) => !p.sample && !p.draft)), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

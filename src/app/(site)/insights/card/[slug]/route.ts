import { insightsCard } from "@/lib/site/insights/card";
import { getPost } from "@/lib/site/insights/posts";

/** A post's branded picture: its title and topics on The Bit and Credit's card. Used when the post has no picture of its own. */
export async function GET(_request: Request, ctx: RouteContext<"/insights/card/[slug]">) {
  const { slug } = await ctx.params;
  const post = await getPost(slug);
  if (!post) return new Response("Not found", { status: 404 });
  return insightsCard({ title: post.title, kicker: post.tags.join("  ·  ") });
}

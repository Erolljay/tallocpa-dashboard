import type { ReactNode } from "react";
import { parseBlocks, parseInline, type Block, type Inline, type ListItem } from "@/lib/audit/markdown";

/**
 * Renders a BIR audit rule card's Markdown as React elements (src/lib/audit/markdown.ts).
 * No HTML is injected: text is text, and only http(s) links become links.
 */
export function MarkdownView({ markdown }: { markdown: string }) {
  return <div className="flex flex-col gap-4 text-body-regular text-text-primary">{parseBlocks(markdown).map((b, i) => <BlockView key={i} block={b} />)}</div>;
}

function InlineView({ text }: { text: string }) {
  return <>{renderInline(parseInline(text))}</>;
}

function renderInline(parts: Inline[]): ReactNode[] {
  return parts.map((p, i) => {
    switch (p.kind) {
      case "text":
        return p.text;
      case "strong":
        return <strong key={i} className="text-body-medium">{renderInline(p.children)}</strong>;
      case "em":
        return <em key={i}>{renderInline(p.children)}</em>;
      case "code":
        return <code key={i} dir="ltr" className="rounded-md bg-background-tertiary-default px-1 py-0.5 text-caption-1-regular">{p.text}</code>;
      case "link":
        return (
          <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" dir="ltr" className="break-all text-button-ghost-foreground underline-offset-2 hover:underline">
            {renderInline(p.children)}
          </a>
        );
    }
  });
}

function Items({ items, ordered }: { items: ListItem[]; ordered: boolean }) {
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag className={ordered ? "flex list-decimal flex-col gap-1.5 ps-6" : "flex list-disc flex-col gap-1.5 ps-6"}>
      {items.map((item, i) => (
        <li key={i}>
          <InlineView text={item.text} />
          {item.children.length > 0 && <div className="mt-1.5"><Items items={item.children} ordered={false} /></div>}
        </li>
      ))}
    </Tag>
  );
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case "heading": {
      if (block.level === 1) return <h2 className="text-title-3-semibold text-text-primary"><InlineView text={block.text} /></h2>;
      if (block.level === 2) return <h3 className="mt-2 text-headline-medium text-text-primary"><InlineView text={block.text} /></h3>;
      return <h4 className="text-body-medium text-text-primary"><InlineView text={block.text} /></h4>;
    }
    case "paragraph":
      return <p className="text-text-secondary"><InlineView text={block.text} /></p>;
    case "list":
      return <div className="text-text-secondary"><Items items={block.items} ordered={block.ordered} /></div>;
    case "quote":
      return (
        <blockquote className="border-s-2 border-separator-border ps-4 text-text-secondary">
          {block.text.split("\n").map((l, i) => <p key={i}><InlineView text={l} /></p>)}
        </blockquote>
      );
    case "code":
      return <pre dir="ltr" className="overflow-x-auto rounded-xl bg-background-tertiary-default p-3 text-caption-1-regular whitespace-pre-wrap">{block.text}</pre>;
    case "rule":
      return <hr className="border-separator-border" />;
    case "table":
      return (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-body-regular">
            <thead className="text-body-medium text-text-tertiary">
              <tr>{block.head.map((h, i) => <th key={i} scope="col" className="pe-4 pb-2 text-start"><InlineView text={h} /></th>)}</tr>
            </thead>
            <tbody>
              {block.rows.map((r, i) => (
                <tr key={i} className="border-t border-separator-border align-top">
                  {r.map((c, j) => <td key={j} className="py-2 pe-4 text-text-secondary"><InlineView text={c} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

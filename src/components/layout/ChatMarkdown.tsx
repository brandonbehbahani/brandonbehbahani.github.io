import { Fragment, type ReactNode } from "react";

type Block =
  | { type: "paragraph" | "heading" | "code"; text: string }
  | { type: "list"; ordered: boolean; start: number; items: string[] };

const LIST_ITEM = /^\s*(?:[-*+•]|(\d+)[.)])\s+(.*)$/;

function parseBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  let code: string[] | null = null;
  let afterBlank = true;

  for (const line of source.split("\n")) {
    if (line.trimStart().startsWith("```")) {
      if (code) blocks.push({ type: "code", text: code.join("\n") });
      code = code ? null : [];
      afterBlank = true;
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    if (!line.trim()) {
      afterBlank = true;
      continue;
    }

    const last = blocks.at(-1);
    const item = LIST_ITEM.exec(line);
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (item) {
      const ordered = item[1] !== undefined;
      if (last?.type === "list" && last.ordered === ordered) {
        last.items.push(item[2] ?? "");
      } else {
        const start = Number(item[1] ?? 1);
        blocks.push({ type: "list", ordered, start, items: [item[2] ?? ""] });
      }
    } else if (heading) {
      blocks.push({ type: "heading", text: heading[1] ?? "" });
    } else if (last?.type === "list" && (!afterBlank || /^\s/.test(line))) {
      last.items.push(`${last.items.pop() ?? ""}\n${line.trim()}`);
    } else if (last?.type === "paragraph" && !afterBlank) {
      last.text += `\n${line}`;
    } else {
      blocks.push({ type: "paragraph", text: line });
    }
    afterBlank = false;
  }
  // The closing fence has not arrived yet.
  if (code) blocks.push({ type: "code", text: code.join("\n") });
  return blocks;
}

function safeHref(url: string): string | undefined {
  try {
    const { protocol, href } = new URL(url);
    return ["http:", "https:", "mailto:"].includes(protocol) ? href : undefined;
  } catch {
    return undefined;
  }
}

/** Groups: code, link label, link address, bold, italic. */
const INLINE =
  /`([^`\n]+)`|\[([^\]\n]+)\]\(([^()\s]+)\)|\*\*(.+?)\*\*|(?<![\w*])\*([^*\s](?:[^*\n]*[^*\s])?)\*(?![\w*])/g;

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, code, label, url, bold, italic] = match;
    if (match.index > end) nodes.push(text.slice(end, match.index));
    end = match.index + whole.length;

    let node: ReactNode;
    if (code !== undefined) {
      node = (
        <code className="rounded bg-elevated px-1 py-0.5 font-mono text-[0.85em]">
          {code}
        </code>
      );
    } else if (label !== undefined && url !== undefined) {
      const href = safeHref(url);
      node = href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-cyan-signal underline decoration-1 underline-offset-2 hover:decoration-2"
        >
          {renderInline(label)}
        </a>
      ) : (
        renderInline(label)
      );
    } else if (bold !== undefined) {
      node = <strong className="font-semibold">{renderInline(bold)}</strong>;
    } else {
      node = <em>{renderInline(italic ?? "")}</em>;
    }
    nodes.push(<Fragment key={match.index}>{node}</Fragment>);
  }
  if (end < text.length) nodes.push(text.slice(end));
  return nodes;
}

/** Bold text that is still being streamed is shown as bold right away. */
function closeBold(text: string): string {
  return text.split("**").length % 2 === 0 ? `${text}**` : text;
}

/**
 * Renders the small Markdown subset that the chat model writes. The text comes from a
 * language model, so it only ever becomes React elements and never HTML.
 */
export function ChatMarkdown({ text, streaming }: { text: string; streaming: boolean }) {
  return (
    <div className="space-y-2.5 break-words">
      {parseBlocks(streaming ? closeBold(text) : text).map((block, index) => {
        switch (block.type) {
          case "code":
            return (
              <pre
                key={index}
                className="overflow-x-auto rounded-md bg-elevated p-2.5 font-mono text-xs"
              >
                {block.text}
              </pre>
            );
          case "list": {
            const items = block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{renderInline(item)}</li>
            ));
            return block.ordered ? (
              <ol key={index} start={block.start} className="list-decimal space-y-1 pl-5">
                {items}
              </ol>
            ) : (
              <ul key={index} className="list-disc space-y-1 pl-5">
                {items}
              </ul>
            );
          }
          case "heading":
            return (
              <p key={index} className="font-semibold">
                {renderInline(block.text)}
              </p>
            );
          case "paragraph":
            return <p key={index}>{renderInline(block.text)}</p>;
        }
      })}
    </div>
  );
}

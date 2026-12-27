import { DOSSIER } from "./knowledge.ts";

const LINK = /\[([^\]\n]*)\]\(([^()\s]*)\)/g;
/** The start of a link at the end of the text. The next chunk can complete it. */
const OPEN_LINK = /\[[^\]\n]{0,200}(?:\](?:\([^()\s]{0,300})?)?$/;

/** Labels in the dossier start with the name of the project that the link belongs to. */
const knownLinks = Array.from(DOSSIER.matchAll(LINK), ([, label = "", url = ""]) => ({
  name: label.split(" ")[0]!.toLowerCase(),
  url,
}));

function sharedPrefixLength(a: string, b: string): number {
  let length = 0;
  while (length < a.length && a[length] === b[length]) length += 1;
  return length;
}

/**
 * Finds the link that a misspelled one stands for, such as ".../härth" labelled "Hearth".
 * The label has to name the project, and the address has to be right up to its last part.
 */
function repair(label: string, url: string): string | undefined {
  return knownLinks
    .filter((link) => label.toLowerCase().includes(link.name))
    .map((link) => ({ link, shared: sharedPrefixLength(link.url, url) }))
    .filter(({ link, shared }) => shared > link.url.replace(/\/$/, "").lastIndexOf("/"))
    .sort((a, b) => b.shared - a.shared)[0]?.link.url;
}

/**
 * Models sometimes misspell or invent addresses. This keeps links whose URL is in the
 * dossier, repairs misspelled ones, and reduces all others to their label. Text is held
 * back while a link is open.
 */
export function createLinkFilter() {
  let held = "";
  const check = (text: string) =>
    text.replace(LINK, (link, label: string, url: string) => {
      if (knownLinks.some((known) => known.url === url)) return link;
      const repaired = repair(label, url);
      return repaired ? `[${label}](${repaired})` : label;
    });

  return {
    push(text: string): string {
      held += text;
      const open = held.search(OPEN_LINK);
      const ready = open === -1 ? held : held.slice(0, open);
      held = held.slice(ready.length);
      return check(ready);
    },
    /** The rest of the text, once the answer is complete. */
    flush(): string {
      const rest = check(held);
      held = "";
      return rest;
    },
  };
}

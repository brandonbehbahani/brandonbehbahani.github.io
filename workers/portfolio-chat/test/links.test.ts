import assert from "node:assert/strict";
import { test } from "node:test";
import { createLinkFilter } from "../src/links.ts";

const HEARTH = "https://github.com/brandonbehbahani/hearth";

/** Sends the text in chunks of `size` characters. */
function filter(text: string, size = text.length): string {
  const links = createLinkFilter();
  let output = "";
  for (let index = 0; index < text.length; index += size) {
    output += links.push(text.slice(index, index + size));
  }
  return output + links.flush();
}

test("keeps known links and removes the address of others, however text is split", () => {
  const input = `See [Hearth](${HEARTH}), [other](https://github.com/brandonbehbahani/other) and [bad](javascript:x). a[0] [x]`;
  const expected = `See [Hearth](${HEARTH}), other and bad. a[0] [x]`;
  for (let size = 1; size <= input.length; size += 1) {
    assert.equal(filter(input, size), expected);
  }
});

test("only holds text back while a link is open", () => {
  const links = createLinkFilter();
  assert.equal(links.push("Look at [Hea"), "Look at ");
  assert.equal(links.push("rth](https://git"), "");
  assert.equal(
    links.push("hub.com/brandonbehbahani/hearth) now"),
    `[Hearth](${HEARTH}) now`,
  );
  assert.equal(links.push(` and [${"x".repeat(300)}`), ` and [${"x".repeat(300)}`);
});

test("repairs a misspelled address if the label names the project", () => {
  // Both were seen in real answers.
  for (const typo of ["härth", "h"]) {
    assert.equal(
      filter(`[Hearth](https://github.com/brandonbehbahani/${typo})`),
      `[Hearth](${HEARTH})`,
    );
  }
  assert.equal(filter("[Hearth](https://github.com/someone/hearth)"), "Hearth");
  assert.equal(filter("[Hearth](https://evil.example/hearth)"), "Hearth");
});

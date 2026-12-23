import { describe, expect, it } from "vitest";
import { createHighlight, resolve } from "../src/lib/anchors";
import { mark, offsetOf, pageText, selectedIn, unmark } from "../src/lib/highlightDom";

function page(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
}

describe("highlights in the page", () => {
  it("takes a selection that ends after the text, as a triple click on the last paragraph does", () => {
    document.body.innerHTML = "<h1>Title</h1><div id=text><p>One</p><p>Two words</p></div><p>After</p>";
    const root = document.querySelector<HTMLElement>("#text")!;
    const [one, two] = Array.from(root.querySelectorAll("p"));
    const select = (from: Node, start: number, to: Node, end: number) => {
      const range = document.createRange();
      range.setStart(from, start);
      range.setEnd(to, end);
      const chosen = selectedIn(root, range);
      return chosen && pageText(root).text.slice(chosen.start, chosen.end).trim();
    };
    expect(select(two!.firstChild!, 0, root.nextSibling!, 0)).toBe("Two words");
    expect(select(two!.firstChild!, 4, two!.firstChild!, 9)).toBe("words");
    expect(select(document.querySelector("h1")!.firstChild!, 0, one!.firstChild!, 2)).toBeNull();
    expect(select(two!.firstChild!, 9, root.nextSibling!, 0)).toBeNull();
  });

  it("reads the page as paragraphs joined by a blank line, like the Android reader", () => {
    const root = page("<h2>Title</h2><p>One <em>two</em> three.</p><ul><li>Four</li><li>Five</li></ul>");
    expect(pageText(root).text).toBe("Title\n\nOne two three.\n\nFour\n\nFive");
  });

  it("finds a selection's place in that text and marks a highlight across inline elements", () => {
    const root = page("<p>One <em>two</em> three.</p><p>Four five.</p>");
    const text = pageText(root);
    const em = root.querySelector("em")!.firstChild!;
    const start = offsetOf(text, em, 1)!;
    const end = offsetOf(text, root.querySelector("p")!.lastChild!, 3)!;
    expect(text.text.slice(start, end)).toBe("wo th");
    const h = createHighlight(text.text, text.text.indexOf("two three"), text.text.indexOf("two three") + 9, "h1", 1);
    const anchor = resolve(h, text.text);
    if (anchor.kind === "notFound") throw new Error("not found");
    mark(root, anchor.start, anchor.end, "h1", false);
    const marks = [...root.querySelectorAll("mark")];
    expect(marks.map((m) => m.textContent).join("")).toBe("two three");
    expect(marks.every((m) => m.dataset.highlight === "h1")).toBe(true);
    // The text itself is unchanged.
    expect(pageText(root).text).toBe(text.text);
  });

  it("takes marks off without touching the page around them", () => {
    const html = '<p>One <em>two</em> three.</p><iframe></iframe><p>Four<mark>five</mark></p>';
    const root = page(html);
    const video = root.querySelector("iframe");
    mark(root, 4, 9, "h1", false);
    mark(root, 6, 12, "h2", true);
    unmark(root);
    expect(root.innerHTML).toBe(html);
    expect(root.querySelector("iframe")).toBe(video);
    expect(root.querySelector("p")!.childNodes).toHaveLength(3);
  });
});

it("line breaks and paragraph gaps keep words apart, as in the Android reader", () => {
  const root = page('<p>One<br>two</p>three<br>four<span class="gap"></span>five<p><br></p><p>six</p>');
  expect(pageText(root).text).toBe("One\ntwo\n\nthree\nfour\n\nfive\n\nsix");
});

it("keeps the space between styled words in a text without paragraphs", () => {
  expect(pageText(page("<b>One</b> <i>two</i> three")).text).toBe("One two three");
  // Between blocks it is only how the page was written.
  expect(pageText(page("<p>One</p> <p>two</p> <b>three</b>")).text).toBe("One\n\ntwo\n\nthree");
});

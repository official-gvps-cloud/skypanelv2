/**
 * Unit tests for pure blog content helpers.
 *
 * `renderBlogHtml` depends on DOMPurify (needs a DOM) so it is not exercised
 * here; `filterBlogIframes` is the post-sanitize safety gate and is pure.
 */
import { describe, expect, it } from "vitest";

import {
  filterBlogIframes,
  isAllowedBlogIframeSrc,
  injectHeadingIds,
  extractHeadings,
  slugifyHeading,
} from "@/pages/blog/lib/blogContent";

describe("isAllowedBlogIframeSrc", () => {
  it("allows https YouTube and Vimeo hosts", () => {
    expect(isAllowedBlogIframeSrc("https://www.youtube.com/embed/abc")).toBe(true);
    expect(isAllowedBlogIframeSrc("https://youtube.com/embed/abc")).toBe(true);
    expect(isAllowedBlogIframeSrc("https://www.youtube-nocookie.com/embed/abc")).toBe(true);
    expect(isAllowedBlogIframeSrc("https://youtube-nocookie.com/embed/abc")).toBe(true);
    expect(isAllowedBlogIframeSrc("https://player.vimeo.com/video/123")).toBe(true);
    expect(isAllowedBlogIframeSrc("https://vimeo.com/123")).toBe(true);
  });

  it("rejects non-https and non-allowlisted hosts", () => {
    expect(isAllowedBlogIframeSrc("http://www.youtube.com/embed/abc")).toBe(false);
    expect(isAllowedBlogIframeSrc("https://evil.com/embed")).toBe(false);
    expect(isAllowedBlogIframeSrc("https://youtube.com.evil.com/embed")).toBe(false);
    expect(isAllowedBlogIframeSrc("https://notyoutube.com/embed/abc")).toBe(false);
    expect(isAllowedBlogIframeSrc("//www.youtube.com/embed/abc")).toBe(false);
    expect(isAllowedBlogIframeSrc("javascript:alert(1)")).toBe(false);
    expect(isAllowedBlogIframeSrc("data:text/html,<h1>x</h1>")).toBe(false);
    expect(isAllowedBlogIframeSrc("")).toBe(false);
    expect(isAllowedBlogIframeSrc("/relative/path")).toBe(false);
  });
});

describe("filterBlogIframes", () => {
  it("keeps allowlisted https YouTube/Vimeo iframes", () => {
    const html =
      '<p>Watch</p><iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" allowfullscreen></iframe>';
    expect(filterBlogIframes(html)).toBe(html);

    const vimeo =
      '<iframe src="https://player.vimeo.com/video/123456" width="640" height="360"></iframe>';
    expect(filterBlogIframes(vimeo)).toBe(vimeo);
  });

  it("removes iframes with disallowed hosts", () => {
    const html =
      '<p>Hi</p><iframe src="https://evil.example/embed"></iframe><p>Bye</p>';
    expect(filterBlogIframes(html)).toBe("<p>Hi</p><p>Bye</p>");
  });

  it("removes iframes with http (non-https) even on allowlisted hosts", () => {
    const html = '<iframe src="http://www.youtube.com/embed/abc"></iframe>';
    expect(filterBlogIframes(html)).toBe("");
  });

  it("removes iframes without src", () => {
    expect(filterBlogIframes("<iframe width=\"100\"></iframe>")).toBe("");
  });

  it("does not touch img tags", () => {
    const html =
      '<p><img src="https://cdn.example/x.png" alt="x" loading="lazy"></p>' +
      '<iframe src="https://evil.com/x"></iframe>';
    expect(filterBlogIframes(html)).toBe(
      '<p><img src="https://cdn.example/x.png" alt="x" loading="lazy"></p>',
    );
  });

  it("handles single-quoted and unquoted src", () => {
    expect(
      filterBlogIframes("<iframe src='https://www.youtube.com/embed/a'></iframe>"),
    ).toContain("youtube.com");
    expect(filterBlogIframes('<iframe src=https://evil.com/x></iframe>')).toBe("");
  });

  it("returns html unchanged when there are no iframes", () => {
    const html = "<h2>Title</h2><p>Body <strong>ok</strong></p>";
    expect(filterBlogIframes(html)).toBe(html);
  });
});

describe("injectHeadingIds / extractHeadings smoke", () => {
  it("slugifies and extracts h2/h3", () => {
    const raw = "<h2>Hello World</h2><h3>Sub Section</h3>";
    const withIds = injectHeadingIds(raw);
    expect(withIds).toContain('id="hello-world"');
    expect(extractHeadings(withIds)).toEqual([
      { id: "hello-world", text: "Hello World", level: 2 },
      { id: "sub-section", text: "Sub Section", level: 3 },
    ]);
    expect(slugifyHeading("Hello World")).toBe("hello-world");
  });
});

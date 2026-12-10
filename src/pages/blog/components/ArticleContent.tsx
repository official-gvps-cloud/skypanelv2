import { useEffect, useRef } from "react";
import { toast } from "@/lib/toast";

import "./BlogProseStyles.css";

interface ArticleContentProps {
  /** Pre-sanitized, heading-id-injected HTML (see lib/blogContent.ts -> renderBlogHtml). */
  html: string;
}

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(tag: string, attrs: Record<string, string>): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el as unknown as SVGElement;
}

/** Lucide-style copy icon (13px, currentColor stroke). */
function buildCopyIcon(): SVGElement {
  const svg = svgEl("svg", {
    xmlns: SVG_NS,
    width: "13",
    height: "13",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  });
  svg.appendChild(svgEl("rect", { width: "14", height: "14", x: "8", y: "8", rx: "2", ry: "2" }));
  svg.appendChild(
    svgEl("path", { d: "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" }),
  );
  return svg;
}

/** Lucide-style check icon (13px, currentColor stroke). */
function buildCheckIcon(): SVGElement {
  const svg = svgEl("svg", {
    xmlns: SVG_NS,
    width: "13",
    height: "13",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2.5",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  });
  svg.appendChild(svgEl("polyline", { points: "20 6 9 17 4 12" }));
  return svg;
}

function buildLabel(text: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.textContent = text;
  return span;
}

/**
 * Renders a sanitized blog article body. Styling lives in BlogProseStyles.css
 * (the `.prose-blog` class) — a plain-CSS, token-driven sheet that mirrors the
 * docs prose model. We deliberately do NOT use Tailwind Typography's `prose`
 * here: `prose-slate` injects hex-based `--tw-prose-*` variables that fight the
 * design-token system and render code blocks too dark / low-contrast.
 *
 * Because the body is server-authored HTML injected via dangerouslySetInnerHTML,
 * we can't drop React onClick handlers into it. Instead a useEffect walks each
 * `<pre>` after render, wraps it in a positioned `.code-block-wrapper`, and
 * appends a Copy button that reads `pre.textContent` into the clipboard with a
 * sonner toast + a transient "Copied" state.
 */
export function ArticleContent({ html }: ArticleContentProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const pendingTimers: number[] = [];

    const pres = root.querySelectorAll("pre");
    pres.forEach((pre) => {
      // Skip if already wired (React reuses DOM across renders of the same html).
      if (pre.parentElement?.classList.contains("code-block-wrapper")) return;

      const wrapper = document.createElement("div");
      wrapper.className = "code-block-wrapper";
      pre.parentNode?.insertBefore(wrapper, pre);
      wrapper.appendChild(pre);

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "copy-btn";
      btn.setAttribute("aria-label", "Copy code to clipboard");
      btn.replaceChildren(buildCopyIcon(), buildLabel("Copy"));
      btn.addEventListener("click", () => {
        const text = pre.textContent ?? "";
        void navigator.clipboard.writeText(text).then(
          () => {
            btn.dataset.copied = "true";
            btn.replaceChildren(buildCheckIcon(), buildLabel("Copied"));
            toast.short("Code copied to clipboard");
            const t = window.setTimeout(() => {
              delete btn.dataset.copied;
              btn.replaceChildren(buildCopyIcon(), buildLabel("Copy"));
            }, 2000);
            pendingTimers.push(t);
          },
          () => toast.errorDescribed("Couldn't copy", "try selecting manually"),
        );
      });
      wrapper.appendChild(btn);
    });

    return () => {
      pendingTimers.forEach((t) => window.clearTimeout(t));
    };
  }, [html]);

  if (!html) return null;
  return (
    <div
      ref={containerRef}
      className={
        "prose-blog min-w-0 max-w-full break-words [overflow-wrap:anywhere] " +
        "[&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:break-normal [&_pre]:[overflow-wrap:normal] " +
        "[&_code]:break-normal [&_img]:max-w-full [&_img]:h-auto " +
        "[&_iframe]:max-w-full [&_iframe]:aspect-video [&_table]:max-w-full"
      }
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

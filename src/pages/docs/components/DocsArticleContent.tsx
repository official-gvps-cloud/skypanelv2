import "./DocsProseStyles.css";

interface DocsArticleContentProps {
  html: string;
}

/**
 * Renders a sanitized documentation article body. Styles are scoped via the
 * `.prose-docs` class defined in DocsProseStyles.css. DOMPurify is applied
 * upstream in lib/docsContent.ts.
 */
export function DocsArticleContent({ html }: DocsArticleContentProps) {
  if (!html) return null;
  return (
    <div
      className="prose-docs min-w-0 max-w-full break-words [overflow-wrap:anywhere] [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:break-normal [&_pre]:[overflow-wrap:normal] [&_code]:break-normal [&_img]:max-w-full [&_img]:h-auto [&_table]:max-w-full"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/**
 * Scroll to top when the route pathname or search changes.
 */
export default function ScrollToTop() {
  const { pathname, search } = useLocation();

  useEffect(() => {
    const scrollToTop = () => {
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      document
        .querySelectorAll<HTMLElement>(".terminal-main-scroll, [data-home-scroller]")
        .forEach((scrollContainer) => {
          scrollContainer.scrollTo({ top: 0, left: 0, behavior: "auto" });
        });
    };

    scrollToTop();
    const frameId = window.requestAnimationFrame(scrollToTop);

    return () => window.cancelAnimationFrame(frameId);
  }, [pathname, search]);

  return null;
}

import type { AppManagerProps } from "./types";
import WordPressAppManager from "./wordpress/WordPressAppManager";
import JoomlaAppManager from "./JoomlaAppManager";
import OpenclawAppManager from "./OpenclawAppManager";
import GenericAppManager from "./GenericAppManager";

/**
 * Dispatches to the per-type app manager based on the `app` discriminator.
 * Unknown types fall back to {@link GenericAppManager}, keeping the Apps tab
 * forward-compatible with new app types Enhance may start returning.
 */
export default function AppManagerRouter(props: AppManagerProps) {
  switch (props.app.app.toLowerCase()) {
    case "wordpress":
      return <WordPressAppManager {...props} />;
    case "joomla":
      return <JoomlaAppManager {...props} />;
    case "openclaw":
      return <OpenclawAppManager {...props} />;
    default:
      return <GenericAppManager {...props} />;
  }
}

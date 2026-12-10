/**
 * Shared types for the Apps tab drill-down managers.
 *
 * An installed application as returned by `GET /hosting/apps/:id/apps`. The
 * Apps tab list renders rows of these and passes the selected row to a
 * per-type manager via {@link AppManagerRouter}.
 */
export interface InstalledApp {
  id: string;
  /** App-type discriminator, e.g. "wordpress" or "joomla". Drives router dispatch. */
  app: string;
  version: string;
  path?: string;
}

/**
 * Props every per-type app manager accepts.
 *
 * Managers receive the list row they're managing rather than re-fetching the
 * installations list — the Apps tab already holds that data.
 */
export interface AppManagerProps {
  subscriptionId: string;
  app: InstalledApp;
  /**
   * Invoked when the manager deletes the app itself (today only
   * {@link GenericAppManager} exposes this; known-type managers defer deletion
   * to the Apps tab list row). Optional so WP/Joomla managers can ignore it.
   */
  onDelete?: () => void;
  /** Opens the in-app OpenClaw chat dialog. Ignored by WP/Joomla managers. */
  onOpenOpenclaw?: () => void;
}

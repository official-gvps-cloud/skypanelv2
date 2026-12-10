import { useState } from "react";
import {
  Bug,
  Globe,
  Paintbrush,
  Puzzle,
  RefreshCw,
  Settings,
  Users as UsersIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
import type { AppManagerProps } from "../types";
import { useWordPressToolkit } from "./useWordPressToolkit";
import { OverviewTab } from "./OverviewTab";
import { PluginsTab } from "./PluginsTab";
import { ThemesTab } from "./ThemesTab";
import { UsersTab } from "./UsersTab";
import { AdvancedTab } from "./AdvancedTab";

/**
 * Tabbed "WordPress toolkit" for a single WordPress installation. Extracted
 * from the former single-file WordPressAppManager; backend calls are
 * unchanged: `/hosting/wordpress/:id/wordpress/:appId/...`.
 *
 * Tabs: Overview (version + site settings), Plugins and Themes (card grids
 * with WordPress.org artwork), Users, Advanced (wp-config debug flags).
 */
export default function WordPressAppManager({ subscriptionId, app }: AppManagerProps) {
  const appId = app.id;
  const toolkit = useWordPressToolkit(subscriptionId, appId, app.version ?? null);
  const [tab, setTab] = useState("overview");

  const pluginCount = toolkit.plugins.length;
  const themeCount = toolkit.themes.length;
  const userCount = toolkit.users.length;

  return (
    <TerminalPanel
      title="WordPress Toolkit"
      banner={
        <div className="flex items-center gap-2">
          {toolkit.version ? (
            <Badge variant="outline" className="text-[10px]">
              <Globe className="h-3 w-3 mr-1" />
              v{toolkit.version}
            </Badge>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            onClick={() => void toolkit.refresh({ refreshCache: true })}
            disabled={toolkit.loading}
          >
            <RefreshCw className={cn("h-3 w-3 mr-1.5", toolkit.loading && "animate-spin")} />
            Refresh
          </Button>
        </div>
      }
    >
      <Tabs value={tab} onValueChange={setTab} className="min-h-0 flex-1">
        <div className="sticky top-0 z-10 border-b border-border/80 bg-card/95 px-3 pt-3 backdrop-blur sm:px-4">
          <TabsList variant="raised" size="comfortable" className="h-auto w-full flex-wrap justify-start">
            <TabsTrigger value="overview">
              <Settings className="mr-1.5 size-4" />
              Overview
            </TabsTrigger>
            <TabsTrigger value="plugins">
              <Puzzle className="mr-1.5 size-4" />
              Plugins ({pluginCount})
            </TabsTrigger>
            <TabsTrigger value="themes">
              <Paintbrush className="mr-1.5 size-4" />
              Themes ({themeCount})
            </TabsTrigger>
            <TabsTrigger value="users">
              <UsersIcon className="mr-1.5 size-4" />
              Users ({userCount})
            </TabsTrigger>
            <TabsTrigger value="advanced">
              <Bug className="mr-1.5 size-4" />
              Advanced
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="overview" className="p-4 sm:p-5">
          <OverviewTab toolkit={toolkit} />
        </TabsContent>
        <TabsContent value="plugins" className="p-4 sm:p-5">
          <PluginsTab toolkit={toolkit} />
        </TabsContent>
        <TabsContent value="themes" className="p-4 sm:p-5">
          <ThemesTab toolkit={toolkit} />
        </TabsContent>
        <TabsContent value="users" className="p-4 sm:p-5">
          <UsersTab toolkit={toolkit} />
        </TabsContent>
        <TabsContent value="advanced" className="p-4 sm:p-5">
          <AdvancedTab toolkit={toolkit} />
        </TabsContent>
      </Tabs>
    </TerminalPanel>
  );
}

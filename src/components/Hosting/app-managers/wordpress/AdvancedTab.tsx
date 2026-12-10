import { Bug } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { WORDPRESS_DEBUG_OPTION_KEYS } from "./types";
import type { WordPressToolkit } from "./useWordPressToolkit";

/**
 * Advanced tab: wp-config debug switches. Values map to Enhance
 * `WordpressConfig` (`repo-docs/enhance-oas3-api.yaml`): WpDebug, WpDebugLog,
 * WpDebugDisplay. Behavior is unchanged from the former single-file manager —
 * only moved out of the main flow.
 */
export function AdvancedTab({ toolkit }: { toolkit: WordPressToolkit }) {
  const { wpDebugFlags, loading, actionLoading } = toolkit;

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <Bug className="h-4 w-4 text-muted-foreground" />
          Debugging <span className="text-muted-foreground font-normal">(wp-config)</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">
          Values map to Enhance <code className="text-[11px]">WordpressConfig</code>:{" "}
          <code className="text-[11px]">WpDebug</code>,{" "}
          <code className="text-[11px]">WpDebugLog</code>,{" "}
          <code className="text-[11px]">WpDebugDisplay</code>.
        </p>
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : (
          WORDPRESS_DEBUG_OPTION_KEYS.map((key) => (
            <div key={key} className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label htmlFor={`wp-debug-${key}`}>{debugLabels[key]}</Label>
                <p className="text-xs text-muted-foreground">{debugDescriptions[key]}</p>
              </div>
              <Switch
                id={`wp-debug-${key}`}
                aria-label={debugLabels[key]}
                checked={wpDebugFlags[key]}
                disabled={loading || actionLoading === `wp-debug-${key}`}
                onCheckedChange={(checked) => void toolkit.setDebugFlag(key, checked)}
              />
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

const debugLabels: Record<(typeof WORDPRESS_DEBUG_OPTION_KEYS)[number], string> = {
  WpDebug: "WP_DEBUG",
  WpDebugLog: "WP_DEBUG_LOG",
  WpDebugDisplay: "WP_DEBUG_DISPLAY",
};

const debugDescriptions: Record<(typeof WORDPRESS_DEBUG_OPTION_KEYS)[number], string> = {
  WpDebug: "Core debug mode (`WP_DEBUG`).",
  WpDebugLog: "Log errors to wp-content/debug.log when debug is on.",
  WpDebugDisplay: "Whether to surface errors on the front end — usually disabled in production.",
};

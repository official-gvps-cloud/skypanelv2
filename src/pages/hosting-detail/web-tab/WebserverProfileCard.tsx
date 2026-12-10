import { ServerCog } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
import type { WebserverKind, WebserverToolCapabilities } from "./webserverTools";
import { WEBSERVER_KIND_LABELS } from "./webserverTools";

interface Props {
  kind: WebserverKind;
  capabilities: WebserverToolCapabilities;
}

export default function WebserverProfileCard({ kind, capabilities }: Props) {
  const tools = [
    capabilities.rewritesMode === "webserver" ? "Webserver rewrites" : null,
    capabilities.rewritesMode === "htaccess" ? ".htaccess rewrites" : null,
    capabilities.htaccessIps ? ".htaccess IP rules" : null,
    capabilities.nginxFastCgi ? "FastCGI cache" : null,
    capabilities.modSecurity ? "ModSecurity" : null,
    capabilities.lsphpSettings ? "LSPHP" : null,
    capabilities.vhostWebserver ? "Custom vhost" : null,
  ].filter(Boolean);

  return (
    <TerminalPanel title="Detected Web Server" prompt="$">
      <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          <ServerCog className="h-3.5 w-3.5 text-primary" />
          Tools below are selected from the detected webserver kind for this website.
        </p>
        <Badge variant={kind === "unknown" || kind === "dummyWebServer" ? "secondary" : "default"}>
          {WEBSERVER_KIND_LABELS[kind]}
        </Badge>
      </div>
      <div className="p-4 sm:p-5">
        {tools.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {tools.map((tool) => (
              <Badge key={tool} variant="secondary">{tool}</Badge>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            No customer-safe web server tools are available for this detected web server kind.
          </p>
        )}
      </div>
    </TerminalPanel>
  );
}

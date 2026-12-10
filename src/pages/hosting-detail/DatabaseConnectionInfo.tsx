import { useState } from "react";
import { Copy, Check, Info } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface DatabaseConnectionInfoProps {
  kind: "mysql" | "postgresql";
  tcpIp: string | null;
  unixUser?: string | null;
}

// Standard Enhance platform socket paths. These are host conventions, not fields in
// the Enhance OAS3 spec (the spec only exposes `unixUser`), so they live here as constants.
const SOCKET_BY_KIND: Record<"mysql" | "postgresql", string> = {
  mysql: "/run/mysqld/mysqld.sock",
  postgresql: "/var/run/postgresql",
};

export default function DatabaseConnectionInfo({ kind, tcpIp, unixUser }: DatabaseConnectionInfoProps) {
  const [copied, setCopied] = useState<string | null>(null);
  const socketPath = SOCKET_BY_KIND[kind];

  const handleCopy = async (value: string, field: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(field);
      setTimeout(() => setCopied((prev) => (prev === field ? null : prev)), 1500);
    } catch {
      toast.error("Failed to copy to clipboard");
    }
  };

  return (
    <section className="rounded-md border border-border bg-muted/30 p-4 space-y-4">
      <div className="flex items-center gap-2">
        <Info className="w-4 h-4 text-primary" />
        <h3 className="text-sm font-semibold">Connection info</h3>
      </div>

      <div className="space-y-2">
        <Label>Connect with Unix socket</Label>
        <p className="text-xs text-muted-foreground">
          Use this when the app and database are on the same server.
        </p>
        <div className="flex items-center gap-2">
          <Input readOnly value={socketPath} className="font-mono" />
          <Button
            type="button"
            variant="outline"
            size="icon"
            title="Copy"
            onClick={() => handleCopy(socketPath, "socket")}
          >
            {copied === "socket" ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          </Button>
        </div>
        {kind === "mysql" && (
          <p className="text-xs text-muted-foreground">
            In PHP, setting the database host to <code className="font-mono">localhost</code> uses the socket automatically.
          </p>
        )}
      </div>

      <div className="space-y-2">
        <Label>Connect with TCP</Label>
        <p className="text-xs text-muted-foreground">
          Use this for remote connections or when the app is on a different server.
        </p>
        <div className="flex items-center gap-2">
          <Input readOnly value={tcpIp ?? ""} placeholder="Not available" className="font-mono" />
          <Button
            type="button"
            variant="outline"
            size="icon"
            title="Copy"
            disabled={!tcpIp}
            onClick={() => tcpIp && handleCopy(tcpIp, "tcp")}
          >
            {copied === "tcp" ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          </Button>
        </div>
      </div>

      {unixUser && (
        <div className="space-y-2">
          <Label>Unix user</Label>
          <div className="flex items-center gap-2">
            <Input readOnly value={unixUser} className="font-mono" />
            <Button
              type="button"
              variant="outline"
              size="icon"
              title="Copy"
              onClick={() => handleCopy(unixUser, "unixUser")}
            >
              {copied === "unixUser" ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{children}</label>;
}

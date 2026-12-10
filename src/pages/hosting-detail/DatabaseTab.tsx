import { useEffect, useState } from "react";
import { Database, Loader2 } from "lucide-react";
import { apiClient } from "@/lib/api";
import { Card, CardContent } from "@/components/ui/card";
import { IconStack } from "@/components/shared/icon-stack";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import MysqlTab from "./MysqlTab";
import PostgresqlPanel from "./PostgresqlPanel";
import type { DatabaseLimit } from "@/lib/hostingDatabaseLimit";

interface DatabaseCapabilities {
  mysqlKind: string | null;
  postgresql: boolean;
}

interface DatabaseConnectionInfo {
  mysqlTcpIp: string | null;
  postgresqlTcpIp: string | null;
  unixUser: string | null;
}

interface DatabaseLimits {
  mysql: DatabaseLimit;
  postgresql: DatabaseLimit;
}

interface DatabaseTabProps {
  subscriptionId: string;
}

function isMariaDbKind(mysqlKind: string | null | undefined): boolean {
  return !!mysqlKind && mysqlKind.toLowerCase().startsWith("maria");
}

export default function DatabaseTab({ subscriptionId }: DatabaseTabProps) {
  const [capabilities, setCapabilities] = useState<DatabaseCapabilities | null>(null);
  const [connectionInfo, setConnectionInfo] = useState<DatabaseConnectionInfo | null>(null);
  const [limits, setLimits] = useState<DatabaseLimits | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const response = await apiClient.get<{
          capabilities: DatabaseCapabilities;
          connectionInfo?: DatabaseConnectionInfo;
          databaseLimits?: DatabaseLimits;
        }>(`/hosting/services/${subscriptionId}/database-capabilities`);
        if (!cancelled) {
          setCapabilities(response?.capabilities ?? { mysqlKind: null, postgresql: false });
          setConnectionInfo(response?.connectionInfo ?? null);
          setLimits(response?.databaseLimits ?? null);
        }
      } catch {
        if (!cancelled) {
          setCapabilities({ mysqlKind: null, postgresql: false });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [subscriptionId]);

  if (loading || !capabilities) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const hasMysql = capabilities.mysqlKind !== null;
  const hasPostgres = capabilities.postgresql === true;

  if (!hasMysql && !hasPostgres) {
    return (
      <Card className="border-l-2 border-l-primary/40 rounded-lg">
        <CardContent className="py-12 flex flex-col items-center text-center">
          <IconStack aria-hidden="true" className="mb-3 h-24 w-22 text-primary">
            <Database className="size-5 text-primary" />
          </IconStack>
          <p className="text-sm text-muted-foreground">
            No databases are supported on this server.
          </p>
        </CardContent>
      </Card>
    );
  }

  const mysqlLabel = isMariaDbKind(capabilities.mysqlKind) ? "MariaDB" : "MySQL";
  const defaultTab = hasMysql ? "mysql" : "postgresql";

  return (
    <Card className="border-l-2 border-l-primary/40 rounded-lg">
      <CardContent className="p-4 sm:p-6">
        <Tabs defaultValue={defaultTab}>
          <TabsList variant="raised">
            {hasMysql && <TabsTrigger value="mysql">{mysqlLabel}</TabsTrigger>}
            {hasPostgres && <TabsTrigger value="postgresql">PostgreSQL</TabsTrigger>}
          </TabsList>
          {/* forceMount keeps both panels mounted so switching tabs preserves their
              state and does not trigger a full remount + refetch each time. Radix
              hides the inactive panel via data-state; we mirror that with `hidden`. */}
          {hasMysql && (
            <TabsContent
              value="mysql"
              forceMount
              className="mt-4 data-[state=inactive]:hidden"
            >
              <MysqlTab
                subscriptionId={subscriptionId}
                flavorLabel={mysqlLabel}
                tcpIp={connectionInfo?.mysqlTcpIp ?? null}
                unixUser={connectionInfo?.unixUser ?? null}
                limit={limits?.mysql ?? null}
              />
            </TabsContent>
          )}
          {hasPostgres && (
            <TabsContent
              value="postgresql"
              forceMount
              className="mt-4 data-[state=inactive]:hidden"
            >
              <PostgresqlPanel
                subscriptionId={subscriptionId}
                tcpIp={connectionInfo?.postgresqlTcpIp ?? null}
                unixUser={connectionInfo?.unixUser ?? null}
                limit={limits?.postgresql ?? null}
              />
            </TabsContent>
          )}
        </Tabs>
      </CardContent>
    </Card>
  );
}

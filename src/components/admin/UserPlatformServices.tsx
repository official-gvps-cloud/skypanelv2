import React from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Box, ExternalLink } from 'lucide-react';
import { IconStack } from '@/components/shared/icon-stack';

export interface PlatformServerRow {
  id: string;
  label: string;
  status: string;
  ipv4: string | null;
  region: string | null;
  plan_name: string | null;
  organization_name: string | null;
  app_count: number;
  created_at: string;
}

interface UserPlatformServicesProps {
  platformServers: PlatformServerRow[];
}

export const UserPlatformServices: React.FC<UserPlatformServicesProps> = ({
  platformServers,
}) => {
  const getStatusBadgeClass = (status: string) => {
    switch (status.toLowerCase()) {
      case 'ready':
        return 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20';
      case 'provisioning':
      case 'installing':
      case 'booting':
      case 'rebooting':
      case 'migrating':
        return 'bg-blue-500/10 text-blue-500 border-blue-500/20';
      case 'degraded':
        return 'bg-amber-500/10 text-amber-500 border-amber-500/20';
      case 'stopped':
      case 'suspended':
        return 'bg-slate-400/10 text-slate-400 border-slate-400/20';
      case 'destroyed':
        return 'bg-red-500/10 text-red-500 border-red-500/20';
      default:
        return 'bg-muted text-muted-foreground border-muted';
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  if (platformServers.length === 0) {
    return (
      <Card className="border-border bg-card border-l-2 border-l-primary/40">
        <CardContent className="flex flex-col items-center justify-center py-12">
          <IconStack aria-hidden="true" className="mb-4 h-24 w-22 text-primary">
            <Box className="size-5 text-primary" />
          </IconStack>
          <h3 className="text-lg font-semibold mb-2">No App Platform servers</h3>
          <p className="text-muted-foreground text-center">
            This user&apos;s organizations have no App Platform servers.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-border bg-card border-l-2 border-l-primary/40">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Box className="h-5 w-5" />
          App Platform ({platformServers.length})
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>IPv4</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Organization</TableHead>
                <TableHead>Apps</TableHead>
                <TableHead>Region</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {platformServers.map((server) => (
                <TableRow key={server.id}>
                  <TableCell className="font-medium">{server.label}</TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={getStatusBadgeClass(server.status)}
                    >
                      {server.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono text-sm">
                    {server.ipv4 || '—'}
                  </TableCell>
                  <TableCell>{server.plan_name || '—'}</TableCell>
                  <TableCell>{server.organization_name || '—'}</TableCell>
                  <TableCell>{server.app_count ?? 0}</TableCell>
                  <TableCell>{server.region || '—'}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {server.created_at ? formatDate(server.created_at) : '—'}
                  </TableCell>
                  <TableCell className="text-right">
                    {server.status === 'destroyed' ? (
                      <span className="text-xs text-muted-foreground">—</span>
                    ) : (
                      <Button variant="outline" size="sm" asChild>
                        <Link to={`/app-platform/${server.id}`}>
                          <ExternalLink className="h-4 w-4 mr-1" />
                          View
                        </Link>
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
};

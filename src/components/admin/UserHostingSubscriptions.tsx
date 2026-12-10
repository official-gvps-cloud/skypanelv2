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
import { Globe, ExternalLink } from 'lucide-react';
import { IconStack } from '@/components/shared/icon-stack';

interface HostingSubscription {
  id: string;
  domain: string | null;
  status: string;
  primary_ip: string | null;
  plan_name: string | null;
  price_monthly: number | null;
  service_type: string | null;
  plan_service_type: string | null;
  next_billing_at: string | null;
  cancelled_at: string | null;
  created_at: string;
}

interface UserHostingSubscriptionsProps {
  hostingSubscriptions: HostingSubscription[];
}

export const UserHostingSubscriptions: React.FC<UserHostingSubscriptionsProps> = ({ hostingSubscriptions }) => {
  const getStatusBadgeClass = (status: string) => {
    switch (status.toLowerCase()) {
      case 'active':
        return 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20';
      case 'suspended':
        return 'bg-amber-500/10 text-amber-500 border-amber-500/20';
      case 'provisioning':
        return 'bg-blue-500/10 text-blue-500 border-blue-500/20';
      case 'cancelled':
        return 'bg-slate-400/10 text-slate-400 border-slate-400/20';
      case 'error':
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

  const formatPrice = (price: number | null) => {
    if (price == null) return '\u2014';
    return `$${parseFloat(String(price)).toFixed(2)}/mo`;
  };

  if (hostingSubscriptions.length === 0) {
    return (
      <Card className="border-border bg-card border-l-2 border-l-primary/40">
        <CardContent className="flex flex-col items-center justify-center py-12">
          <IconStack aria-hidden="true" className="mb-4 h-24 w-22 text-primary">
            <Globe className="size-5 text-primary" />
          </IconStack>
          <h3 className="text-lg font-semibold mb-2">No Hosting Subscriptions</h3>
          <p className="text-muted-foreground text-center">
            This user doesn't have any web hosting subscriptions yet.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-border bg-card border-l-2 border-l-primary/40">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Globe className="h-5 w-5" />
          Hosting Subscriptions ({hostingSubscriptions.length})
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Domain</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>IP Address</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Price</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {hostingSubscriptions.map((sub) => (
                <TableRow key={sub.id}>
                  <TableCell className="font-medium">
                    {sub.domain || '\u2014'}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={getStatusBadgeClass(sub.status)}
                    >
                      {sub.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono text-sm">
                    {sub.primary_ip || '\u2014'}
                  </TableCell>
                  <TableCell>
                    {sub.plan_name || '\u2014'}
                  </TableCell>
                  <TableCell>
                    {sub.service_type || sub.plan_service_type || '\u2014'}
                  </TableCell>
                  <TableCell>
                    {formatPrice(sub.price_monthly)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDate(sub.created_at)}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        asChild
                      >
                        <Link to={`/hosting/${sub.id}`}>
                          <ExternalLink className="h-4 w-4 mr-1" />
                          View
                        </Link>
                      </Button>
                    </div>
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

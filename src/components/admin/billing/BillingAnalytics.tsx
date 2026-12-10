import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '@/lib/api';
import { toast } from '@/lib/toast';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { BarChart3, Download, Loader2, RefreshCw } from 'lucide-react';

interface AnalyticsData {
  mrr: number;
  mrrLabel: string;
  churnRate: number;
  arpu: number;
  payingOrgs: number;
  byPlan: { label: string; revenue: number }[];
  byRegion: { label: string; revenue: number }[];
}

export function BillingAnalytics() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get<{ analytics: AnalyticsData }>('/admin/billing/analytics');
      setData(res.analytics);
    } catch (e: any) {
      toast.errorDescribed('Failed to load billing analytics', e.message || 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const handleExport = () => {
    window.open('/api/admin/billing/analytics/export', '_blank');
  };

  const fmt = (n: number) =>
    new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' }).format(n);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{data.mrrLabel}</p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={fetchAnalytics} disabled={loading} className="gap-2">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={handleExport} className="gap-2">
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-l-2 border-l-primary/40">
          <CardHeader className="pb-2">
            <CardDescription>Trailing 30-Day Revenue</CardDescription>
            <CardTitle className="text-2xl">{fmt(data.mrr)}</CardTitle>
          </CardHeader>
        </Card>
        <Card className="border-l-2 border-l-primary/40">
          <CardHeader className="pb-2">
            <CardDescription>Paying Organizations</CardDescription>
            <CardTitle className="text-2xl">{data.payingOrgs}</CardTitle>
          </CardHeader>
        </Card>
        <Card className="border-l-2 border-l-primary/40">
          <CardHeader className="pb-2">
            <CardDescription>ARPU</CardDescription>
            <CardTitle className="text-2xl">{fmt(data.arpu)}</CardTitle>
          </CardHeader>
        </Card>
        <Card className="border-l-2 border-l-primary/40">
          <CardHeader className="pb-2">
            <CardDescription>Churn Rate</CardDescription>
            <CardTitle className="text-2xl">{data.churnRate.toFixed(1)}%</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="border-l-2 border-l-primary/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BarChart3 className="h-4 w-4" />
              Revenue by Plan
            </CardTitle>
          </CardHeader>
          <CardContent>
            {data.byPlan.length === 0 ? (
              <p className="text-sm text-muted-foreground">No plan revenue data.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Plan</TableHead>
                    <TableHead className="text-right">Revenue</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.byPlan.map((item) => (
                    <TableRow key={item.label}>
                      <TableCell className="font-medium">{item.label}</TableCell>
                      <TableCell className="text-right">{fmt(item.revenue)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card className="border-l-2 border-l-primary/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BarChart3 className="h-4 w-4" />
              Revenue by Region
            </CardTitle>
          </CardHeader>
          <CardContent>
            {data.byRegion.length === 0 ? (
              <p className="text-sm text-muted-foreground">No region revenue data.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Region</TableHead>
                    <TableHead className="text-right">Revenue</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.byRegion.map((item) => (
                    <TableRow key={item.label}>
                      <TableCell className="font-medium">
                        <Badge variant="outline">{item.label}</Badge>
                      </TableCell>
                      <TableCell className="text-right">{fmt(item.revenue)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

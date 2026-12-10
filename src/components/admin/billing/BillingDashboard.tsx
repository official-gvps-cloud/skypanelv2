import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { fullWidthTabsListClass } from '@/lib/portalTabs';
import { BillingOverview } from './BillingOverview';
import { BillingClientList } from './BillingClientList';
import { BillingTransactions } from './BillingTransactions';
import { BillingInvoices } from './BillingInvoices';
import { EgressBilling } from './EgressBilling';
import { BillingDisputes } from './BillingDisputes';
import { BillingDunning } from './BillingDunning';
import { BillingAnalytics } from './BillingAnalytics';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { LayoutDashboard, Users, Receipt, FileText, ArrowUpDown, AlertOctagon, BellRing, BarChart3 } from 'lucide-react';

type BillingTab =
  | 'overview'
  | 'clients'
  | 'transactions'
  | 'invoices'
  | 'egress'
  | 'disputes'
  | 'dunning'
  | 'analytics';

const BILLING_TABS: readonly BillingTab[] = [
  'overview',
  'clients',
  'transactions',
  'invoices',
  'egress',
  'disputes',
  'dunning',
  'analytics',
];

interface BillingDashboardProps {
  filteredEgressPricing: any[];
  filteredLiveEgressUsage: any[];
  filteredEgressHistory: any[];
  egressPricingLoading: boolean;
  liveEgressUsageLoading: boolean;
  egressHistoryLoading: boolean;
  egressPricingSyncing: boolean;
  egressExecuting: boolean;
  savingEgressRegionId: string | null;
  egressHistoryMonth: string;
  onFetchLiveEgressUsage: () => void;
  onSyncEgressPricing: () => void;
  onExecuteEgressBilling: () => void;
  onUpdateEgressPricingRegion: (regionId: string, payload: any) => void;
  onFetchEgressHistory: () => void;
  onSetEgressHistoryMonth: (month: string) => void;
  formatCurrency: (amount: number | null | undefined) => string;
  formatDateTime: (value: string | null | undefined) => string;
}

export const BillingDashboard: React.FC<BillingDashboardProps> = ({
  filteredEgressPricing,
  filteredLiveEgressUsage,
  filteredEgressHistory,
  egressPricingLoading,
  liveEgressUsageLoading,
  egressHistoryLoading,
  egressPricingSyncing,
  egressExecuting,
  savingEgressRegionId,
  egressHistoryMonth,
  onFetchLiveEgressUsage,
  onSyncEgressPricing,
  onExecuteEgressBilling,
  onUpdateEgressPricingRegion,
  onFetchEgressHistory,
  onSetEgressHistoryMonth,
  formatCurrency,
  formatDateTime,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const activeTab = BILLING_TABS.includes(tabParam as BillingTab) ? (tabParam as BillingTab) : 'overview';

  const handleTabChange = (next: string) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'overview') {
      params.delete('tab');
    } else {
      params.set('tab', next);
    }
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="space-y-6 p-6 pb-16">
      <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-4">
        <TabsList variant="raised" size="comfortable" className={fullWidthTabsListClass(8)}>
          <TabsTrigger value="overview">
            <LayoutDashboard className="mr-1.5 size-4" />
            Overview
          </TabsTrigger>
          <TabsTrigger value="clients">
            <Users className="mr-1.5 size-4" />
            Clients
          </TabsTrigger>
          <TabsTrigger value="transactions">
            <ArrowUpDown className="mr-1.5 size-4" />
            Transactions
          </TabsTrigger>
          <TabsTrigger value="invoices">
            <FileText className="mr-1.5 size-4" />
            Invoices
          </TabsTrigger>
          <TabsTrigger value="egress">
            <Receipt className="mr-1.5 size-4" />
            Egress Billing
          </TabsTrigger>
          <TabsTrigger value="disputes">
            <AlertOctagon className="mr-1.5 size-4" />
            Disputes
          </TabsTrigger>
          <TabsTrigger value="dunning">
            <BellRing className="mr-1.5 size-4" />
            Dunning
          </TabsTrigger>
          <TabsTrigger value="analytics">
            <BarChart3 className="mr-1.5 size-4" />
            Analytics
          </TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="space-y-4">
          <BillingOverview />
        </TabsContent>
        <TabsContent value="clients" className="space-y-4">
          <Card className="border-l-2 border-l-primary/40">
            <CardHeader>
              <CardTitle>Client Billing</CardTitle>
              <CardDescription>
                View and manage client wallet balances and billing status.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <BillingClientList />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="transactions" className="space-y-4">
          <Card className="border-l-2 border-l-primary/40">
            <CardHeader>
              <CardTitle>Transactions</CardTitle>
              <CardDescription>
                Global history of all payment transactions and adjustments.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <BillingTransactions />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="invoices" className="space-y-4">
          <Card className="border-l-2 border-l-primary/40">
            <CardHeader>
              <CardTitle>Invoices</CardTitle>
              <CardDescription>
                Generated invoices with editable line items, due dates, tax, and payment history.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <BillingInvoices />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="egress" className="space-y-4">
          <EgressBilling
            filteredEgressPricing={filteredEgressPricing}
            filteredLiveEgressUsage={filteredLiveEgressUsage}
            filteredEgressHistory={filteredEgressHistory}
            egressPricingLoading={egressPricingLoading}
            liveEgressUsageLoading={liveEgressUsageLoading}
            egressHistoryLoading={egressHistoryLoading}
            egressPricingSyncing={egressPricingSyncing}
            egressExecuting={egressExecuting}
            savingEgressRegionId={savingEgressRegionId}
            egressHistoryMonth={egressHistoryMonth}
            onFetchLiveEgressUsage={onFetchLiveEgressUsage}
            onSyncEgressPricing={onSyncEgressPricing}
            onExecuteEgressBilling={onExecuteEgressBilling}
            onUpdateEgressPricingRegion={onUpdateEgressPricingRegion}
            onFetchEgressHistory={onFetchEgressHistory}
            onSetEgressHistoryMonth={onSetEgressHistoryMonth}
            formatCurrency={formatCurrency}
            formatDateTime={formatDateTime}
          />
        </TabsContent>
        <TabsContent value="disputes" className="space-y-4">
          <BillingDisputes />
        </TabsContent>
        <TabsContent value="dunning" className="space-y-4">
          <BillingDunning />
        </TabsContent>
        <TabsContent value="analytics" className="space-y-4">
          <BillingAnalytics />
        </TabsContent>
      </Tabs>
    </div>
  );
};

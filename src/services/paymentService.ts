/**
 * Payment Service for SkyPanelV2 Frontend
 * Handles PayRam crypto top-ups and wallet management
 */

import { apiClient } from '@/lib/api';



export interface CryptoTopupRequest {

  amount: number;

  currency: string;

  description: string;

}



export interface CryptoTopupResult {

  success: boolean;

  referenceId?: string;

  checkoutUrl?: string;

  expiresAt?: string;

  error?: string;

  /** Error classification from the API (e.g. 'fraud_review', 'AMOUNT_EXCEEDS_MAX'). */
  code?: string;

  /** FraudLabsPro transaction id, present when a payment is flagged/denied. */
  fraudlabsproId?: string;

}



export interface PayramCheckoutConfig {

  minTopup: number;

  maxTopup: number;

  firstTopupMax: number;

}



export type PayramIntentStatus =

  | 'open'

  | 'partially_filled'

  | 'filled'

  | 'over_filled'

  | 'cancelled';



export interface PayramTopupIntent {

  id: string;

  referenceId: string | null;

  amountRequestedUsd: number;

  status: PayramIntentStatus;

  filledAmountUsd: number | null;

  currency: string | null;

  confirmationCurrent: number | null;

  confirmationRequired: number | null;

  expiresAt: string;

  /** PayRam hosted-checkout URL (server stores or reconstructs it) — resume banner source. */
  checkoutUrl: string | null;

  creditedAt: string | null;

  createdAt: string;

}



export interface WalletBalance {

  balance: number;

}



export interface WalletTransaction {

  id: string;

  amount: number;

  currency: string;

  type: 'credit' | 'debit';

  description: string;

  /** Ledger payment_method (e.g. wallet_debit, wallet_transfer). Used for spend metrics. */
  paymentMethod?: string;

  paymentId?: string;

  balanceBefore?: number | null;

  balanceAfter: number | null;

  /** 'platform'/'hosting' remain for pre-merge historical ledger rows (migrations 166/178). */
  walletType?: 'main' | 'hosting' | 'platform';

  category?: 'volume' | 'other';

  createdAt: string;

}



export interface PaymentHistory {

  id: string;

  amount: number;

  currency: string;

  description: string;

  status: 'completed' | 'failed' | 'cancelled' | 'refunded';

  provider: string;

  providerPaymentId?: string;

  createdAt: string;

  updatedAt: string;

}



/**
 * One row of GET /api/invoices (customer-facing, org-scoped). Row shape from
 * InvoiceService.listInvoices; totalAmount is a non-negative magnitude
 * (credit-net receipts were normalized by migration 201) — netDirection says
 * which way it moved the wallet, so render it signed (+/-) and colored.
 */
export interface InvoiceListItem {

  id: string;

  organizationId: string;

  organizationName: string | null;

  invoiceNumber: string;

  totalAmount: number;

  /** Net wallet impact: 'debit' = money out (charge), 'credit' = money in, 'neutral' = zero/unknown. */
  netDirection?: 'credit' | 'debit' | 'neutral';

  currency: string;

  dueDate: string | null;

  status: string;

  amountPaid: number;

  createdAt: string;

}



export interface PaymentTransactionDetail {

  id: string;

  organizationId: string;

  amount: number;

  currency: string;

  description: string;

  status: PaymentHistory['status'];

  provider: string;

  paymentMethod: string;

  providerPaymentId?: string;

  type: 'credit' | 'debit';

  balanceBefore: number | null;

  balanceAfter: number | null;

  metadata: Record<string, unknown> | null;

  createdAt: string;

  updatedAt: string;

  category?: 'volume' | 'reserved_ip' | 'other';

  organizationName?: string;

  volumeBilling?: VolumeBillingBreakdown | null;

  reservedIpBilling?: ReservedIpBillingBreakdown | null;

}

export interface VolumeBillingBreakdown {

  volume_id: string;

  volume_label: string | null;

  volume_region: string | null;

  vps_id: string | null;

  vps_label: string | null;

  size_gb: number | null;

  hours_billed: number | null;

  price_per_gb_hour: number | null;

  billing_period_start: string | null;

  billing_period_end: string | null;

}

export interface ReservedIpBillingBreakdown {

  reserved_ip_id: string;

  address: string | null;

  region: string | null;

  hours_billed: number | null;

  hourly_rate: number | null;

  billing_period_start: string | null;

  billing_period_end: string | null;

}



export interface VPSUptimeInstance {

  id: string;

  label: string;

  status: string;

  createdAt: string;

  activeHours: number;

  hourlyRate: number;

  estimatedCost: number;

  lastBilledAt: string | null;

}



export interface VPSUptimeSummary {

  totalActiveHours: number;

  totalEstimatedCost: number;

  vpsInstances: VPSUptimeInstance[];

}



export interface BillingSummary {

  totalSpentThisMonth: number;

  totalSpentAllTime: number;

  activeVPSCount: number;

  monthlyEstimate: number;
}



export interface VolumeBillingPricing {

  is_active: boolean;

  per_gb_month: number;

  per_gb_hour: number;

  min_size_gb: number;

  max_size_gb: number;

}



export interface VolumeBillingVolumeRow {

  id: string;

  label: string;

  size_gb: number;

  region: string;

  status: string;

  vps_id: string | null;

  vps_label: string | null;

  monthly_cost: number;

  hourly_cost: number;

  billed_to_date: number;

}



export interface VolumeBillingChargeRow {

  id: string;

  volume_id: string;

  volume_label: string | null;

  size_gb: number;

  hours_billed: number;

  total_amount: number;

  price_per_gb_hour: number;

  billing_period_start: string;

  billing_period_end: string;

  status: string;

  created_at: string;

}



export interface VolumeBillingSnapshot {

  pricing: VolumeBillingPricing;

  volumes: VolumeBillingVolumeRow[];

  charges: VolumeBillingChargeRow[];

}



class PaymentService {

  /**
   * Create a PayRam crypto top-up intent (wallet funding). Returns the hosted
   * checkout URL plus the reference id used for status polling.
   */
  async createCryptoTopup(request: CryptoTopupRequest): Promise<CryptoTopupResult> {
    try {
      const data = await apiClient.post<any>('/payments/create-payment', request);
      return { success: true, referenceId: data.referenceId, checkoutUrl: data.checkoutUrl, expiresAt: data.expiresAt };
    } catch (error: any) {
      console.error('Create crypto top-up error:', error);
      return {
        success: false,
        error: error.reason || error.message || 'Network error occurred',
        code: error.code,
        fraudlabsproId: error.fraudlabsproId,
      };
    }
  }

  /**
   * Load PayRam checkout limits (min/max/first-topup cap) for UI hints
   */
  async getPayramConfig(): Promise<{
    success: boolean;
    config?: PayramCheckoutConfig;
    error?: string;
  }> {
    try {
      const data = await apiClient.get<any>('/payments/payram/config');
      if (!data.success) {
        return { success: false, error: data?.error || 'Failed to load crypto checkout configuration' };
      }
      const configData = (data.config ?? {}) as Record<string, unknown>;
      return {
        success: true,
        config: {
          minTopup: typeof configData.minTopup === 'number' ? configData.minTopup : 5,
          maxTopup: typeof configData.maxTopup === 'number' ? configData.maxTopup : 10000,
          firstTopupMax: typeof configData.firstTopupMax === 'number' ? configData.firstTopupMax : 0,
        },
      };
    } catch (error: any) {
      console.error('Get PayRam config error:', error);
      return { success: false, error: error.message || 'Failed to load crypto checkout configuration' };
    }
  }

  /**
   * Poll the status of a PayRam top-up intent (org-scoped; the backend
   * reconciles stale intents against PayRam before answering)
   */
  async getPayramIntentStatus(referenceId: string): Promise<PayramTopupIntent | null> {
    try {
      const data = await apiClient.get<any>(`/payments/payram/intents/${encodeURIComponent(referenceId)}/status`);
      return data.intent ?? null;
    } catch (error) {
      console.error('Get PayRam intent status error:', error);
      return null;
    }
  }

  /**
   * The org's most recent crypto top-up intent, any status (billing return
   * page fallback when no reference id is in the URL)
   */
  async getLatestPayramIntent(): Promise<PayramTopupIntent | null> {
    try {
      const data = await apiClient.get<any>('/payments/payram/intents/latest');
      return data.intent ?? null;
    } catch (error) {
      console.error('Get latest PayRam intent error:', error);
      return null;
    }
  }

  /**

   * Get wallet balance for the organization

   */

  async getWalletBalance(): Promise<WalletBalance | null> {
    try {
      const data = await apiClient.get<WalletBalance>('/payments/wallet/balance');
      return { balance: data.balance };
    } catch (error) {
      console.error('Get wallet balance error:', error);
      return null;
    }
  }

  /**

   * Get wallet transactions for the organization

   */

  async getWalletTransactions(
    limit: number = 50,
    offset: number = 0
  ): Promise<{
    transactions: WalletTransaction[];
    hasMore: boolean;
  }> {
    try {
      const data = await apiClient.get<any>(`/payments/wallet/transactions?limit=${limit}&offset=${offset}`);
      const transactionsSource = (Array.isArray(data.transactions) ? data.transactions : []) as Array<Record<string, unknown>>;

      return {
        transactions: transactionsSource.map((tx) => {
          const amountRaw = tx.amount;
          const amountValue = typeof amountRaw === 'string'
            ? parseFloat(amountRaw)
            : typeof amountRaw === 'number'
              ? amountRaw
              : null;
          const amount = amountValue !== null && Number.isFinite(amountValue) ? amountValue : 0;
          const txRecord = tx as Record<string, unknown>;
          const balanceRaw = txRecord.balanceAfter ?? txRecord.balance_after;
          const balanceBeforeRaw = txRecord.balanceBefore ?? txRecord.balance_before;
          const balanceAfter =
            typeof balanceRaw === 'string'
              ? parseFloat(balanceRaw)
              : typeof balanceRaw === 'number' && Number.isFinite(balanceRaw)
                ? balanceRaw
                : null;
          const balanceBefore =
            typeof balanceBeforeRaw === 'string'
              ? parseFloat(balanceBeforeRaw)
              : typeof balanceBeforeRaw === 'number' && Number.isFinite(balanceBeforeRaw)
                ? balanceBeforeRaw
                : balanceAfter !== null
                  ? parseFloat((balanceAfter - amount).toFixed(6))
                  : null;
          const typeValue = (tx as Record<string, unknown>).type;
          const type = typeValue === 'credit' || typeValue === 'debit' ? typeValue : (amount >= 0 ? 'credit' : 'debit');
          const createdAtValue = (tx as Record<string, unknown>).createdAt ?? (tx as Record<string, unknown>).created_at;
          const createdAt = typeof createdAtValue === 'string' ? createdAtValue : '';
          const descriptionValue = txRecord.description;
          const description = typeof descriptionValue === 'string' ? descriptionValue : 'Unknown transaction';
          const paymentIdValue = txRecord.paymentId ?? txRecord.payment_id;
          const paymentId = typeof paymentIdValue === 'string' ? paymentIdValue : undefined;
          const currencyValue = typeof txRecord.currency === 'string' ? txRecord.currency : 'USD';
          const walletTypeValue = txRecord.walletType ?? txRecord.wallet_type;
          const walletType =
            walletTypeValue === 'hosting' || walletTypeValue === 'platform'
              ? walletTypeValue
              : 'main';
          const paymentMethodRaw =
            txRecord.paymentMethod ?? txRecord.payment_method;
          const paymentMethod =
            typeof paymentMethodRaw === 'string' ? paymentMethodRaw : undefined;

          return {
            id: String(txRecord.id ?? ''),
            amount,
            type,
            description,
            paymentMethod,
            paymentId,
            currency: currencyValue,
            balanceBefore,
            balanceAfter,
            walletType,
            createdAt,
          };
        }),
        hasMore: Boolean(data.pagination?.hasMore),
      };
    } catch (error: any) {
      console.error('Get wallet transactions error:', error);
      throw error instanceof Error
        ? error
        : new Error('Failed to load wallet transactions');
    }
  }



  /**

   * Get payment history for the organization

   */

  async getPaymentHistory(
    limit: number = 50,
    offset: number = 0,
    status?: string
  ): Promise<{
    payments: PaymentHistory[];
    hasMore: boolean;
  }> {
    try {
      const params = new URLSearchParams({
        limit: limit.toString(),
        offset: offset.toString(),
      });
      if (status) {
        params.append('status', status);
      }
      const data = await apiClient.get<any>(`/payments/history?${params.toString()}`);
      const paymentsSource = (Array.isArray(data.payments) ? data.payments : []) as Array<Record<string, unknown>>;

      return {
        payments: paymentsSource.map((payment) => ({
          id: String(payment.id ?? ''),
          amount: typeof payment.amount === 'string' ? parseFloat(payment.amount) : Number(payment.amount ?? 0),
          currency: typeof payment.currency === 'string' ? payment.currency : 'USD',
          description: typeof payment.description === 'string' ? payment.description : 'Payment',
          status: (payment.status as PaymentHistory['status']) ?? 'completed',
          provider: typeof payment.provider === 'string' ? payment.provider : 'unknown',
          providerPaymentId: typeof payment.provider_payment_id === 'string' ? payment.provider_payment_id : undefined,
          createdAt: typeof payment.created_at === 'string' ? payment.created_at : '',
          updatedAt: typeof payment.updated_at === 'string' ? payment.updated_at : '',
        })),
        hasMore: Boolean(data.pagination?.hasMore),
      };
    } catch (error: any) {
      console.error('Get payment history error:', error);
      throw error instanceof Error
        ? error
        : new Error('Failed to load payment history');
    }
  }



  /**

   * Get a single payment transaction by ID

   */

  async getTransactionById(transactionId: string): Promise<{
    success: boolean;
    transaction?: PaymentTransactionDetail;
    error?: string;
  }> {
    try {
      const data = await apiClient.get<any>(`/payments/transactions/${transactionId}`);
      const transaction = data.transaction;
      return {
        success: true,
        transaction: {
          id: transaction.id,
          organizationId: transaction.organizationId,
          amount: transaction.amount,
          currency: transaction.currency,
          description: transaction.description,
          status: transaction.status,
          provider: transaction.provider,
          paymentMethod: transaction.paymentMethod,
          providerPaymentId: transaction.providerPaymentId,
          type: transaction.type,
          balanceBefore: transaction.balanceBefore ?? null,
          balanceAfter: transaction.balanceAfter,
          metadata: transaction.metadata || null,
          createdAt: transaction.createdAt,
          updatedAt: transaction.updatedAt,
        },
      };
    } catch (error: any) {
      console.error('Get transaction error:', error);
      return { success: false, error: error.message || 'Network error occurred' };
    }
  }



  /**

   * Create an invoice from a single transaction

   */

  async createInvoiceFromTransaction(transactionId: string): Promise<{
    success: boolean;
    invoiceId?: string;
    invoiceNumber?: string;
    error?: string;
  }> {
    try {
      const data = await apiClient.post<any>(`/invoices/from-transaction/${transactionId}`);
      return { success: true, invoiceId: data.invoiceId, invoiceNumber: data.invoiceNumber };
    } catch (error: any) {
      console.error('Create transaction invoice error:', error);
      return { success: false, error: error.message || 'Network error occurred' };
    }
  }



  /**
   * @deprecated Self-service payouts are disabled server-side (POST /payments/refund 403s).
   */
  async createRefund(
    _email: string,
    _amount: number,
    _currency: string,
    _reason: string
  ): Promise<CryptoTopupResult> {
    return {
      success: false,
      error: 'Self-service refunds are disabled. Contact support or an administrator.',
    };
  }



  /**

   * List invoices for the organization (org-scoped server-side).
   * Optional status/type filters are applied by GET /api/invoices (invalid or
   * empty values would 400, so callers pass undefined for "all" and this
   * method drops them from the querystring). Errors PROPAGATE — apiClient
   * errors carry `.status` — so query hooks can render dedicated error/403
   * states instead of an empty list masquerading as "no invoices".

   */

  async getInvoices(
    limit: number = 50,
    offset: number = 0,
    filters?: { status?: string; type?: string }
  ): Promise<{ invoices: InvoiceListItem[]; hasMore: boolean }> {
    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
    });
    if (filters?.status) params.set('status', filters.status);
    if (filters?.type) params.set('type', filters.type);
    const data = await apiClient.get<{
      success: boolean;
      invoices: InvoiceListItem[];
      pagination: { limit: number; offset: number; hasMore: boolean };
    }>(`/invoices?${params.toString()}`);
    return {
      invoices: data.invoices ?? [],
      hasMore: data.pagination?.hasMore ?? false,
    };
  }



  /**

   * Get VPS uptime summary for the organization

   */

  async getVPSUptimeSummary(): Promise<{
    success: boolean;
    data?: VPSUptimeSummary;
    error?: string;
  }> {
    try {
      const data = await apiClient.get<any>('/vps/uptime-summary');
      return {
        success: true,
        data: {
          totalActiveHours: data.totalActiveHours,
          totalEstimatedCost: data.totalEstimatedCost,
          vpsInstances: data.vpsInstances,
        },
      };
    } catch (error: any) {
      console.error('Get VPS uptime summary error:', error);
      return { success: false, error: error.message || 'Network error occurred' };
    }
  }



  async getBillingSummary(): Promise<{
    success: boolean;
    summary?: BillingSummary;
    error?: string;
  }> {
    try {
      const data = await apiClient.get<any>('/payments/billing/summary');
      return { success: true, summary: data.summary };
    } catch (error: any) {
      console.error('Get billing summary error:', error);
      if ((error as any).status === 403) {
        return { success: false, error: 'Organization access required' };
      }
      return { success: false, error: error.message || 'Network error occurred' };
    }
  }


  async getVolumesBilling(): Promise<{
    success: boolean;
    pricing?: VolumeBillingPricing;
    volumes?: VolumeBillingVolumeRow[];
    charges?: VolumeBillingChargeRow[];
    error?: string;
  }> {
    try {
      const data = await apiClient.get<any>('/payments/volumes');
      return {
        success: true,
        pricing: data.pricing,
        volumes: data.volumes ?? [],
        charges: data.charges ?? [],
      };
    } catch (error: any) {
      console.error('Get volumes billing error:', error);
      if ((error as any).status === 403) {
        return { success: false, error: 'Organization access required' };
      }
      return { success: false, error: error.message || 'Network error occurred' };
    }
  }
}



export const paymentService = new PaymentService();

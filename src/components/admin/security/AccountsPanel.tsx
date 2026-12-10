import { Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SecurityWorkspaceFrame } from "@/components/admin/security/SecurityWorkspaceFrame";
import type { AccountOverrideForm, AccountSearchResult } from "@/components/admin/security/types";
import type { RateLimitOverrideSummary } from "@/components/admin/rate-limit-monitoring/types";
import { formatDateTime, formatNumber, formatWindowMinutes } from "@/components/admin/rate-limit-monitoring/utils";

interface AccountsPanelProps {
  accountSearch: string;
  onAccountSearchChange: (value: string) => void;
  accountSearchLoading: boolean;
  onSearchAccounts: () => void;
  accountResults: AccountSearchResult[];
  selectedAccount: AccountSearchResult | null;
  onSelectAccount: (account: AccountSearchResult) => void;
  accountForm: AccountOverrideForm;
  onAccountFormChange: (form: AccountOverrideForm) => void;
  onClearSelectedAccount: () => void;
  savingAccountOverride: boolean;
  onSubmitAccountOverride: () => void;
  overrides: RateLimitOverrideSummary[];
  deletingOverrideId: string | null;
  onDeleteAccountOverride: (override: RateLimitOverrideSummary) => void;
  overrideDialogOpen: boolean;
  onOverrideDialogOpenChange: (open: boolean) => void;
}

export function AccountsPanel({
  accountSearch,
  onAccountSearchChange,
  accountSearchLoading,
  onSearchAccounts,
  accountResults,
  selectedAccount,
  onSelectAccount,
  accountForm,
  onAccountFormChange,
  onClearSelectedAccount,
  savingAccountOverride,
  onSubmitAccountOverride,
  overrides,
  deletingOverrideId,
  onDeleteAccountOverride,
  overrideDialogOpen,
  onOverrideDialogOpenChange,
}: AccountsPanelProps) {
  return (
    <div className="space-y-4">
      <SecurityWorkspaceFrame
        title="Find customer account"
        description="Account overrides follow the authenticated user ID. Recent IPs are auto-detected for context only."
        actions={
          <Button size="sm" variant="outline" onClick={() => onOverrideDialogOpenChange(true)}>
            New override
          </Button>
        }
      >
        <div className="space-y-4 p-4">
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              onSearchAccounts();
            }}
          >
            <Input
              value={accountSearch}
              onChange={(event) => onAccountSearchChange(event.target.value)}
              placeholder="Search name or email"
            />
            <Button type="submit" disabled={accountSearchLoading}>
              <Search className="mr-2 h-4 w-4" />
              Search
            </Button>
          </form>

          <div className="overflow-x-auto border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead>Recent IPs</TableHead>
                  <TableHead>Current override</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {accountResults.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                      Search for a customer to inspect recent IPs and grant an account-level override.
                    </TableCell>
                  </TableRow>
                ) : (
                  accountResults.map((account) => (
                    <TableRow key={account.id}>
                      <TableCell>
                        <div className="font-medium text-foreground">{account.name || account.email}</div>
                        <div className="text-xs text-muted-foreground">{account.email}</div>
                      </TableCell>
                      <TableCell>
                        {account.recentIps.length === 0 ? (
                          <span className="text-xs text-muted-foreground">No recent IPs</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {account.recentIps.slice(0, 3).map((entry) => (
                              <Badge key={entry.ip} variant="outline" className="font-mono text-[11px]">
                                {entry.ip}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        {account.activeOverride ? (
                          <span className="text-sm">
                            {formatNumber(account.activeOverride.maxRequests)} /{" "}
                            {formatWindowMinutes(account.activeOverride.windowMs)} min
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">Default policy</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            onSelectAccount(account);
                            onOverrideDialogOpenChange(true);
                          }}
                        >
                          Use account
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      </SecurityWorkspaceFrame>

      <SecurityWorkspaceFrame
        title="Active account overrides"
        description="Authenticated users currently using a custom rate limit budget."
      >
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>Budget</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {overrides.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                    No active account overrides.
                  </TableCell>
                </TableRow>
              ) : (
                overrides.map((override) => (
                  <TableRow key={override.id}>
                    <TableCell>
                      <div className="font-medium text-foreground">{override.userName || override.userEmail}</div>
                      <div className="text-xs text-muted-foreground">{override.userEmail}</div>
                    </TableCell>
                    <TableCell>
                      {formatNumber(override.maxRequests)} / {formatWindowMinutes(override.windowMs)} min
                    </TableCell>
                    <TableCell className="max-w-sm truncate">
                      {override.reason || <span className="text-muted-foreground">No reason</span>}
                    </TableCell>
                    <TableCell>{formatDateTime(override.expiresAt)}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        disabled={deletingOverrideId === override.id}
                        onClick={() => onDeleteAccountOverride(override)}
                      >
                        Remove
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </SecurityWorkspaceFrame>

      <Dialog open={overrideDialogOpen} onOpenChange={onOverrideDialogOpenChange}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Account override</DialogTitle>
            <DialogDescription>
              Raise a trusted customer&apos;s authenticated request budget without whitelisting their IP.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              onSubmitAccountOverride();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="security-account-email">Account email</Label>
              <Input
                id="security-account-email"
                type="email"
                value={accountForm.email}
                onChange={(event) => {
                  onClearSelectedAccount();
                  onAccountFormChange({ ...accountForm, userId: "", email: event.target.value });
                }}
                placeholder="customer@example.com"
              />
            </div>
            {selectedAccount?.recentIps.length ? (
              <div className="border bg-muted/30 p-3">
                <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">
                  Auto-detected recent IPs
                </p>
                <div className="flex flex-wrap gap-2">
                  {selectedAccount.recentIps.map((entry) => (
                    <Badge key={entry.ip} variant="secondary" className="font-mono">
                      {entry.ip}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="security-account-max">Max requests</Label>
                <Input
                  id="security-account-max"
                  type="number"
                  min={1}
                  value={accountForm.maxRequests}
                  onChange={(event) =>
                    onAccountFormChange({ ...accountForm, maxRequests: Number(event.target.value) })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="security-account-window">Window minutes</Label>
                <Input
                  id="security-account-window"
                  type="number"
                  min={1}
                  value={accountForm.windowMinutes}
                  onChange={(event) =>
                    onAccountFormChange({ ...accountForm, windowMinutes: Number(event.target.value) })
                  }
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="security-account-reason">Reason</Label>
              <Textarea
                id="security-account-reason"
                value={accountForm.reason}
                onChange={(event) => onAccountFormChange({ ...accountForm, reason: event.target.value })}
                placeholder="Why this account needs a higher budget"
                rows={3}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="security-account-expiry">Expires at</Label>
              <Input
                id="security-account-expiry"
                type="datetime-local"
                value={accountForm.expiresAt}
                onChange={(event) => onAccountFormChange({ ...accountForm, expiresAt: event.target.value })}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOverrideDialogOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingAccountOverride}>
                {savingAccountOverride ? "Saving…" : "Save account override"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

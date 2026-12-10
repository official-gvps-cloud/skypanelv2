import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { AlertTriangle, Check, Copy, Dices, Eye, EyeOff, Key, Loader2, Shield } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { CreateVPSForm } from '@/types/vps';
import { apiClient } from '@/lib/api';
import { generatePassword } from '@/lib/generatePassword';
import { getPasswordStrength, validatePassword } from '@/lib/passwordStrength';
import { toast } from '@/lib/toast';
import { useAvailableReservedIps } from '@/hooks/useReservedIps';
import { getUserFriendlyErrorMessage } from '@/lib/providerErrors';
import { BackupConfiguration } from './BackupConfiguration';
import { CostSummary } from './CostSummary';
import {
  type CheckoutAdjustmentsValue,
} from '@/components/billing/CheckoutAdjustments';

interface SSHKey {
  id: number | string;
  label: string;
  ssh_key: string;
  created: string;
}

interface LinodeConfigurationProps {
  formData: Partial<CreateVPSForm>;
  onChange: (updates: Partial<CreateVPSForm>) => void;
  checkoutAdjustments?: CheckoutAdjustmentsValue;
  onCheckoutChange?: (next: CheckoutAdjustmentsValue) => void;
}

const AUTO_IPV4 = '__auto__';

export default function LinodeConfiguration({
  formData,
  onChange,
  checkoutAdjustments,
  onCheckoutChange,
}: LinodeConfigurationProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [sshKeys, setSshKeys] = useState<SSHKey[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [keysError, setKeysError] = useState<any>(null);
  const [passwordError, setPasswordError] = useState<string>('');

  const { regionKey, available: availableReservedIps } =
    useAvailableReservedIps(formData.region);

  // Clear reserved selection if it no longer matches the region / available list.
  useEffect(() => {
    if (!formData.reservedIpId) return;
    const stillValid = availableReservedIps.some(
      (ip) => ip.id === formData.reservedIpId,
    );
    if (!stillValid) {
      onChange({ reservedIpId: undefined });
    }
  }, [availableReservedIps, formData.reservedIpId, onChange]);

  // Fetch SSH keys on mount
  useEffect(() => {
    const fetchSSHKeys = async () => {
      try {
        setLoadingKeys(true);
        setKeysError(null);
        const providerId = formData.provider_id || 'active';
        const data = await apiClient.get<{ ssh_keys?: SSHKey[] }>(`/vps/providers/${providerId}/ssh-keys`);

        setSshKeys(data.ssh_keys || []);
      } catch (err: any) {
        console.error('Failed to fetch SSH keys:', err);
        setKeysError(err);
      } finally {
        setLoadingKeys(false);
      }
    };

    fetchSSHKeys();
  }, [formData.provider_id]);

  const handlePasswordChange = (password: string) => {
    onChange({ rootPassword: password });
    const error = validatePassword(password);
    setPasswordError(error);
  };

  const handleCopyPassword = async () => {
    if (!formData.rootPassword) return;
    try {
      await navigator.clipboard.writeText(formData.rootPassword);
      setCopiedPassword(true);
      toast.short('Password copied');
      setTimeout(() => setCopiedPassword(false), 1500);
    } catch {
      toast.error('Failed to copy to clipboard');
    }
  };

  const handleSSHKeyToggle = (keyId: number | string) => {
    const currentKeys = formData.sshKeys || [];
    const keyIdStr = String(keyId);

    if (currentKeys.includes(keyIdStr)) {
      onChange({ sshKeys: currentKeys.filter(k => k !== keyIdStr) });
    } else {
      onChange({ sshKeys: [...currentKeys, keyIdStr] });
    }
  };

  const passwordStrength = getPasswordStrength(formData.rootPassword || '');
  const usingReservedIp = Boolean(formData.reservedIpId);

  return (
    <div className="space-y-6">
      {/* Root Password - Required */}
      <div className="space-y-2">
        <Label htmlFor="root-password" className="text-sm font-medium text-foreground">
          Root Password *
        </Label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Input
              id="root-password"
              type={showPassword ? 'text' : 'password'}
              value={formData.rootPassword || ''}
              onChange={(e) => handlePasswordChange(e.target.value)}
              placeholder="Enter a strong password"
              className={cn(
                "pr-10",
                passwordError && formData.rootPassword ? 'border-destructive' : ''
              )}
              autoComplete="new-password"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => handlePasswordChange(generatePassword())}
            className="shrink-0"
            title="Generate a strong random password"
          >
            <Dices className="h-4 w-4 mr-1.5" />
            Generate
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="shrink-0"
            title="Copy password"
            aria-label="Copy password to clipboard"
            disabled={!formData.rootPassword}
            onClick={() => void handleCopyPassword()}
          >
            {copiedPassword ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          </Button>
        </div>
        
        {/* Password strength indicator */}
        {formData.rootPassword && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Password strength:</span>
              <span className={cn(
                "font-medium",
                passwordStrength.label === 'Weak' && 'text-red-500',
                passwordStrength.label === 'Medium' && 'text-yellow-500',
                passwordStrength.label === 'Strong' && 'text-green-500'
              )}>
                {passwordStrength.label}
              </span>
            </div>
            <div className="h-1.5 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
              <div
                className={cn("h-full transition-all duration-300", passwordStrength.color)}
                style={{ width: `${passwordStrength.strength}%` }}
              />
            </div>
          </div>
        )}
        
        {passwordError && formData.rootPassword && (
          <p className="text-xs text-destructive">{passwordError}</p>
        )}
        <p className="text-xs text-muted-foreground">
          Must be at least 12 characters with uppercase, lowercase, and numbers
        </p>
      </div>

      {/* SSH Keys - Optional */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Key className="h-4 w-4 text-muted-foreground" />
          <Label className="text-sm font-medium text-foreground">
            SSH Keys (Optional)
          </Label>
        </div>

        {loadingKeys ? (
          <div className="flex items-center justify-center py-4 space-x-2">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span className="text-sm text-muted-foreground">Loading SSH keys...</span>
          </div>
        ) : keysError ? (
          <div className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  {getUserFriendlyErrorMessage(keysError, 'linode')}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  SSH keys are optional. You can continue without them.
                </p>
              </div>
            </div>
          </div>
        ) : sshKeys.length === 0 ? (
          <div className="rounded-lg border border-dashed p-4 text-center">
            <p className="text-sm text-muted-foreground">
              No SSH keys found. You can add SSH keys in the SSH Keys page.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {sshKeys.map((key) => {
              const isSelected = (formData.sshKeys || []).includes(String(key.id));

              return (
                <button
                  key={key.id}
                  type="button"
                  onClick={() => handleSSHKeyToggle(key.id)}
                  aria-pressed={isSelected}
                  className={cn(
                    "flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-all",
                    isSelected
                      ? 'border-primary bg-primary/10 dark:bg-primary/20'
                      : 'border-border hover:border-primary/40 hover:bg-muted/40',
                  )}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    readOnly
                    tabIndex={-1}
                    className="mt-0.5 h-4 w-4 pointer-events-none text-primary focus:ring-primary border rounded"
                  />
                  <span className="flex-1 min-w-0">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {key.label}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground font-mono">
                      {key.ssh_key.substring(0, 50)}...
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Linode-specific options */}
      <div className="space-y-4 pt-2 border-t">
        <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
          <Shield className="h-4 w-4" />
          Additional Options
        </h4>

        {/* Backups with frequency selection */}
        {formData.type && (
          <BackupConfiguration
            planId={formData.type}
            backupsEnabled={formData.backups || false}
            backupFrequency={formData.backup_frequency || "weekly"}
            onBackupsChange={(enabled) => onChange({ backups: enabled })}
            onFrequencyChange={(frequency) => onChange({ backup_frequency: frequency })}
          />
        )}

        {/* Public IPv4 — automatic or reserved */}
        <div className="space-y-2">
          <Label className="text-sm font-medium text-foreground">
            Public IPv4
          </Label>
          <Select
            value={formData.reservedIpId || AUTO_IPV4}
            onValueChange={(value) => {
              if (value === AUTO_IPV4) {
                onChange({ reservedIpId: undefined });
              } else {
                onChange({ reservedIpId: value });
              }
            }}
            disabled={!regionKey}
          >
            <SelectTrigger>
              <SelectValue
                placeholder={
                  regionKey ? 'Select public IPv4' : 'Select a region first'
                }
              />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={AUTO_IPV4}>Automatic (ephemeral)</SelectItem>
              {availableReservedIps.map((ip) => (
                <SelectItem key={ip.id} value={ip.id}>
                  {ip.address} (reserved)
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            {regionKey && availableReservedIps.length === 0 ? (
              <>
                No unused reserved IPs in this region.{' '}
                <Link
                  to="/reserved-ips"
                  className="text-primary underline underline-offset-2"
                >
                  Reserve one
                </Link>{' '}
                first, then create the VPS.
              </>
            ) : (
              <>
                Choose a reserved address to use as this VPS&apos;s primary
                public IPv4, or keep automatic assignment.
              </>
            )}
          </p>
        </div>

        {/* Private IP */}
        <label className="flex items-start gap-3 cursor-pointer group">
          <input
            type="checkbox"
            checked={formData.privateIP || false}
            onChange={(e) => onChange({ privateIP: e.target.checked })}
            className="mt-0.5 h-4 w-4 text-primary focus:ring-primary border rounded"
          />
          <div className="flex-1">
            <p className="text-sm font-medium text-foreground group-hover:text-primary transition-colors">
              Private IP
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Add a private IPv4 for same-region internal networking.
            </p>
          </div>
        </label>
      </div>

      {/* Cost Summary */}
      {formData.type && (
        <CostSummary
          planId={formData.type}
          backupsEnabled={formData.backups || false}
          backupFrequency={formData.backup_frequency || "none"}
          checkoutAdjustments={checkoutAdjustments}
          onCheckoutChange={onCheckoutChange}
        />
      )}

      {/* Configuration summary */}
      <div className="rounded-lg bg-muted p-4 space-y-2">
        <h4 className="text-sm font-semibold text-foreground">Configuration Summary</h4>
        <div className="space-y-1 text-xs text-muted-foreground">
          <div className="flex justify-between">
            <span>Root Password:</span>
            <span className="font-medium text-foreground">
              {formData.rootPassword ? '••••••••' : 'Not set'}
            </span>
          </div>
          <div className="flex justify-between">
            <span>SSH Keys:</span>
            <span className="font-medium text-foreground">
              {(formData.sshKeys || []).length} selected
            </span>
          </div>
          <div className="flex justify-between">
            <span>Backups:</span>
            <span className="font-medium text-foreground">
              {formData.backups 
                ? `Enabled (${formData.backup_frequency === 'daily' ? 'Daily' : 'Weekly'})`
                : 'Disabled'}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Public IPv4:</span>
            <span className="font-medium text-foreground">
              {usingReservedIp
                ? availableReservedIps.find((ip) => ip.id === formData.reservedIpId)
                    ?.address || 'Reserved'
                : 'Automatic'}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Private IP:</span>
            <span className="font-medium text-foreground">
              {formData.privateIP ? 'Enabled' : 'Disabled'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

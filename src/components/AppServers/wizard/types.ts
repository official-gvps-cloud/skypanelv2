/**
 * Shared shape for the App Platform create wizard.
 *
 * Deliberately local to the wizard — App Platform purchases are monthly-prepaid
 * from the shared main wallet and Docker-only, so they have nothing in common
 * with `CreateVPSForm` beyond region.
 */

export const WIZARD_STEPS = [
  { id: 1, title: "Plan", hint: "Size the server" },
  { id: 2, title: "Region", hint: "Pick a datacenter" },
  { id: 3, title: "Network", hint: "IP and backups" },
  { id: 4, title: "Access", hint: "Root password and SSH keys" },
  { id: 5, title: "Review", hint: "Confirm and pay" },
] as const;

export type WizardStepId = (typeof WIZARD_STEPS)[number]["id"];

export interface PlatformPlanOption {
  id: string;
  name: string;
  price_monthly: number | string;
  backup_price_monthly?: number | string;
  min_ram_mb?: number;
  linode_type?: string;
  /** Admin-authored spec jsonb: vcpus/cpu/cores, memory/ram, disk/storage, transfer/bandwidth. */
  specifications?: Record<string, unknown>;
}

export interface WizardState {
  planId: string;
  region: string;
  /** Empty string = automatic assignment by Linode. */
  reservedIpId: string;
  backupsEnabled: boolean;
  label: string;
  /** Customer-set root password, strength-checked before submit. */
  rootPassword: string;
  /** Selected org SSH key ids (user_ssh_keys id or linode_key_id). */
  sshKeys: string[];
}

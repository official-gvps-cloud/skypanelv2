import { Switch } from "@/components/ui/switch";
import { Frame, FramePanel, FrameTitle, FrameDescription } from "@/components/shared/frame";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { ReservedIpSelect } from "./ReservedIpSelect";

interface StepNetworkProps {
  region: string;
  reservedIpId: string;
  onReservedIpChange: (id: string) => void;
  backupsEnabled: boolean;
  onBackupsChange: (enabled: boolean) => void;
  backupPrice: number;
}

export function StepNetwork({
  region,
  reservedIpId,
  onReservedIpChange,
  backupsEnabled,
  onBackupsChange,
  backupPrice,
}: StepNetworkProps) {
  const { formatPrice } = useMoneyFormat();

  return (
    <Frame stacked dense className="gap-3 bg-transparent p-0">
      <FramePanel className="border-l-2 border-l-primary/40 px-4 py-4">
        <ReservedIpSelect
          region={region}
          value={reservedIpId}
          onChange={onReservedIpChange}
        />
      </FramePanel>

      <FramePanel className="border-l-2 border-l-primary/40 px-4 py-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <FrameTitle>Automatic backups</FrameTitle>
            <FrameDescription className="mt-1 max-w-lg">
              The server is backed up daily. Billed monthly with your plan — a
              mid-period enable charges only the remaining part of the month.
            </FrameDescription>
          </div>
          <Switch checked={backupsEnabled} onCheckedChange={onBackupsChange} />
        </div>
        <div className="mt-2 text-xs text-muted-foreground">
          +{formatPrice(backupPrice)} / month
        </div>
      </FramePanel>
    </Frame>
  );
}

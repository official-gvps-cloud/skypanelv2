import { ServerFirewallPanel } from "@/components/firewalls/ServerFirewallPanel";

export default function FirewallTab({ instanceId }: { instanceId: string }) {
  return <ServerFirewallPanel kind="vps" serverId={instanceId} />;
}

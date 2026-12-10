import { ServerFirewallPanel } from "@/components/firewalls/ServerFirewallPanel";

export default function AppServerFirewallsTab({ serverId }: { serverId: string }) {
  return <ServerFirewallPanel kind="platform" serverId={serverId} />;
}

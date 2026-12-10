import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SECURITY_TABS, getSecurityNavItem } from "@/components/admin/security/config";

/** Raised wrapping tab strip — natural-width triggers so tools never squeeze. */
export function SecurityNavRail() {
  return (
    <TabsList
      variant="raised"
      size="comfortable"
      className="flex h-auto w-full flex-wrap justify-start"
    >
      {SECURITY_TABS.map((id) => {
        const item = getSecurityNavItem(id);
        const Icon = item.icon;
        return (
          <TabsTrigger key={id} value={id} className="h-auto flex-none px-3 py-1.5">
            <Icon className="size-4" />
            {item.label}
          </TabsTrigger>
        );
      })}
    </TabsList>
  );
}

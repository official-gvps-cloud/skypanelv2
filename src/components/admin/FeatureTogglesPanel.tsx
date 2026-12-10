import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useEnhanceAdminStatus, useLinodeAdminStatus, useSupportChatAdminStatus, useAppPlatformAdminStatus } from "@/hooks/useEnhanceAdmin";
import { hostingKeys, vpsProductKeys } from "@/hooks/useHosting";
import { platformKeys } from "@/hooks/usePlatform";
import { apiClient } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Loader2, Globe, Server, AlertTriangle, MessageCircle, Container } from "lucide-react";
import { toast } from "@/lib/toast";

export function FeatureTogglesPanel() {
  const queryClient = useQueryClient();
  const { data: enhanceStatus, isLoading: enhanceLoading, refetch: refetchEnhance } = useEnhanceAdminStatus();
  const { data: linodeStatus, isLoading: linodeLoading, refetch: refetchLinode } = useLinodeAdminStatus();
  const { data: supportChatStatus, isLoading: supportChatLoading, refetch: refetchSupportChat } = useSupportChatAdminStatus();
  const { data: platformStatus, isLoading: platformLoading, refetch: refetchPlatform } = useAppPlatformAdminStatus();
  const [enhanceToggling, setEnhanceToggling] = useState(false);
  const [linodeToggling, setLinodeToggling] = useState(false);
  const [supportChatToggling, setSupportChatToggling] = useState(false);
  const [platformToggling, setPlatformToggling] = useState(false);

  const handleEnhanceToggle = async (enabled: boolean) => {
    setEnhanceToggling(true);
    try {
      const work = (async () => {
        await apiClient.patch("/admin/enhance/status", { enabled });
        await refetchEnhance();
        await queryClient.invalidateQueries({ queryKey: hostingKeys.status() });
      })();
      toast.promise(work, {
        loading: `${enabled ? "Enabling" : "Disabling"} Enhance web hosting…`,
        success: `Enhance web hosting ${enabled ? "enabled" : "disabled"}`,
        error: (e: any) => e?.message || "Failed to toggle Enhance",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setEnhanceToggling(false);
    }
  };

  const handleLinodeToggle = async (enabled: boolean) => {
    setLinodeToggling(true);
    try {
      const work = (async () => {
        await apiClient.patch("/admin/linode/status", { enabled });
        await refetchLinode();
        await queryClient.invalidateQueries({ queryKey: vpsProductKeys.all });
      })();
      toast.promise(work, {
        loading: `${enabled ? "Enabling" : "Disabling"} VPS / Linode hosting…`,
        success: `VPS / Linode hosting ${enabled ? "enabled" : "disabled"}`,
        error: (e: any) => e?.message || "Failed to toggle VPS hosting",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setLinodeToggling(false);
    }
  };

  const handleSupportChatToggle = async (enabled: boolean) => {
    setSupportChatToggling(true);
    try {
      const work = (async () => {
        await apiClient.patch("/admin/support-chat/status", { enabled });
        await refetchSupportChat();
      })();
      toast.promise(work, {
        loading: `${enabled ? "Enabling" : "Disabling"} AI support chat…`,
        success: `AI support chat ${enabled ? "enabled" : "disabled"}`,
        error: (e: any) => e?.message || "Failed to toggle support chat",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setSupportChatToggling(false);
    }
  };

  const handlePlatformToggle = async (enabled: boolean) => {
    setPlatformToggling(true);
    try {
      const work = (async () => {
        await apiClient.patch("/admin/app-platform/status", { enabled });
        await refetchPlatform();
        await queryClient.invalidateQueries({ queryKey: platformKeys.all });
        await queryClient.invalidateQueries({ queryKey: ["admin", "app-platform"] });
      })();
      toast.promise(work, {
        loading: `${enabled ? "Enabling" : "Disabling"} App Platform…`,
        success: `App Platform ${enabled ? "enabled" : "disabled"}`,
        error: (e: any) => e?.message || "Failed to toggle App Platform",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setPlatformToggling(false);
    }
  };

  if (enhanceLoading || linodeLoading || supportChatLoading || platformLoading) {
    return (
      <Card className="border-l-2 border-l-primary/40">
        <CardContent className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  const canToggleEnhance = enhanceStatus?.hardEnabled && enhanceStatus?.envConfigured;
  const canToggleLinode = linodeStatus?.hardEnabled && linodeStatus?.envConfigured;
  const canToggleSupportChat = supportChatStatus?.hardEnabled && supportChatStatus?.envConfigured;
  const canTogglePlatform = platformStatus?.hardEnabled && platformStatus?.envConfigured;

  return (
    <div className="space-y-6">
      <Card className="border-border">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Globe className="h-5 w-5" />
            Enhance web hosting
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <p className="text-xs text-muted-foreground">Hard gate</p>
              <Badge variant={enhanceStatus?.hardEnabled ? "default" : "secondary"}>
                {enhanceStatus?.hardEnabled ? "On" : "Off"}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Environment</p>
              <Badge variant={enhanceStatus?.envConfigured ? "default" : "destructive"}>
                {enhanceStatus?.envConfigured ? "OK" : "Incomplete"}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Runtime</p>
              <Badge variant={enhanceStatus?.runtimeEnabled ? "default" : "secondary"}>
                {enhanceStatus?.runtimeEnabled ? "On" : "Off"}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Effective</p>
              <Badge variant={enhanceStatus?.effectiveEnabled ? "default" : "secondary"}>
                {enhanceStatus?.effectiveEnabled ? "Active" : "Inactive"}
              </Badge>
            </div>
          </div>
          {enhanceStatus?.missingEnv && enhanceStatus.missingEnv.length > 0 && (
            <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              <span className="inline-flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4" />
                Missing: {enhanceStatus.missingEnv.join(", ")}
              </span>
            </div>
          )}
          <div className="flex items-center gap-2 pt-1">
            <Switch
              id="toggle-enhance-runtime"
              checked={enhanceStatus?.runtimeEnabled || false}
              onCheckedChange={handleEnhanceToggle}
              disabled={!canToggleEnhance || enhanceToggling}
            />
            <Label htmlFor="toggle-enhance-runtime" className="text-sm">
              {enhanceToggling ? <Loader2 className="inline h-4 w-4 animate-spin" /> : "Runtime enabled (customers)"}
            </Label>
          </div>
        </CardContent>
      </Card>

      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Server className="h-5 w-5" />
            VPS compute
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <p className="text-xs text-muted-foreground">Provider credential</p>
              <Badge variant={linodeStatus?.hardEnabled ? "default" : "secondary"}>
                {linodeStatus?.hardEnabled ? "Set" : "Missing"}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Config</p>
              <Badge variant={linodeStatus?.envConfigured ? "default" : "destructive"}>
                {linodeStatus?.envConfigured ? "OK" : "Incomplete"}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Runtime</p>
              <Badge variant={linodeStatus?.runtimeEnabled ? "default" : "secondary"}>
                {linodeStatus?.runtimeEnabled ? "On" : "Off"}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Effective</p>
              <Badge variant={linodeStatus?.effectiveEnabled ? "default" : "secondary"}>
                {linodeStatus?.effectiveEnabled ? "Active" : "Inactive"}
              </Badge>
            </div>
          </div>
          {linodeStatus?.missingEnv && linodeStatus.missingEnv.length > 0 && (
            <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              <span className="inline-flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4" />
                Missing: {linodeStatus.missingEnv.join(", ")}
              </span>
            </div>
          )}
          <div className="flex items-center gap-2 pt-1">
            <Switch
              id="toggle-linode-runtime"
              checked={linodeStatus?.runtimeEnabled || false}
              onCheckedChange={handleLinodeToggle}
              disabled={!canToggleLinode || linodeToggling}
            />
            <Label htmlFor="toggle-linode-runtime" className="text-sm">
              {linodeToggling ? <Loader2 className="inline h-4 w-4 animate-spin" /> : "Runtime enabled (customers)"}
            </Label>
          </div>
        </CardContent>
      </Card>

      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Container className="h-5 w-5" />
            App Platform
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <p className="text-xs text-muted-foreground">Provider credential</p>
              <Badge variant={platformStatus?.hardEnabled ? "default" : "secondary"}>
                {platformStatus?.hardEnabled ? "Set" : "Missing"}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Config</p>
              <Badge variant={platformStatus?.envConfigured ? "default" : "destructive"}>
                {platformStatus?.envConfigured ? "OK" : "Incomplete"}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Runtime</p>
              <Badge variant={platformStatus?.runtimeEnabled ? "default" : "secondary"}>
                {platformStatus?.runtimeEnabled ? "On" : "Off"}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Effective</p>
              <Badge variant={platformStatus?.effectiveEnabled ? "default" : "secondary"}>
                {platformStatus?.effectiveEnabled ? "Active" : "Inactive"}
              </Badge>
            </div>
          </div>
          {platformStatus?.missingEnv && platformStatus.missingEnv.length > 0 && (
            <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              <span className="inline-flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4" />
                Missing: {platformStatus.missingEnv.join(", ")}
              </span>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            GitHub App {platformStatus?.github?.configured ? "configured" : "incomplete"} — required for git deploys, not for enabling the product.
          </p>
          <div className="flex items-center gap-2 pt-1">
            <Switch
              id="toggle-app-platform-runtime"
              checked={platformStatus?.runtimeEnabled || false}
              onCheckedChange={handlePlatformToggle}
              disabled={!canTogglePlatform || platformToggling}
            />
            <Label htmlFor="toggle-app-platform-runtime" className="text-sm">
              {platformToggling ? <Loader2 className="inline h-4 w-4 animate-spin" /> : "Runtime enabled (customers)"}
            </Label>
          </div>
        </CardContent>
      </Card>

      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <MessageCircle className="h-5 w-5" />
            AI support chat
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* hardEnabled === envConfigured for support chat (Z.AI key/URL/model); one badge. */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <p className="text-xs text-muted-foreground">Credentials</p>
              <Badge
                variant={
                  supportChatStatus?.envConfigured ? "default" : "destructive"
                }
              >
                {supportChatStatus?.envConfigured ? "OK" : "Incomplete"}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Runtime</p>
              <Badge variant={supportChatStatus?.runtimeEnabled ? "default" : "secondary"}>
                {supportChatStatus?.runtimeEnabled ? "On" : "Off"}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Effective</p>
              <Badge variant={supportChatStatus?.effectiveEnabled ? "default" : "secondary"}>
                {supportChatStatus?.effectiveEnabled ? "Active" : "Inactive"}
              </Badge>
            </div>
          </div>
          {supportChatStatus?.missingEnv && supportChatStatus.missingEnv.length > 0 && (
            <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              <span className="inline-flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4" />
                Missing: {supportChatStatus.missingEnv.join(", ")}
              </span>
            </div>
          )}
          <div className="flex items-center gap-2 pt-1">
            <Switch
              id="toggle-support-chat-runtime"
              checked={supportChatStatus?.runtimeEnabled || false}
              onCheckedChange={handleSupportChatToggle}
              disabled={!canToggleSupportChat || supportChatToggling}
            />
            <Label htmlFor="toggle-support-chat-runtime" className="text-sm">
              {supportChatToggling ? <Loader2 className="inline h-4 w-4 animate-spin" /> : "Runtime enabled (customers)"}
            </Label>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

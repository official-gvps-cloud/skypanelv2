import { useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { Loader2, Mail, ShieldCheck } from "lucide-react";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  selectItems,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";

interface Domain {
  id: string;
  domain: string;
  is_primary?: boolean;
}

interface Props {
  subscriptionId: string;
  domains: Domain[];
}

export default function MailSslCard({ subscriptionId, domains }: Props) {
  const [selectedDomainId, setSelectedDomainId] = useState<string>("");
  const [issuing, setIssuing] = useState(false);

  useEffect(() => {
    if (domains.length === 0) {
      setSelectedDomainId("");
      return;
    }
    const exists = domains.some((d) => d.id === selectedDomainId);
    if (!exists) setSelectedDomainId(domains[0].id);
  }, [domains, selectedDomainId]);

  const handleIssue = async () => {
    if (!selectedDomainId) return;
    const domain = domains.find((d) => d.id === selectedDomainId);
    if (!confirm(`Issue a Let's Encrypt certificate for mail.${domain?.domain}?`)) return;
    setIssuing(true);
    try {
      const work = apiClient.post(
        `/hosting/web/${subscriptionId}/domains/${selectedDomainId}/mail-ssl`,
      );
      toast.promise(work, {
        loading: "Requesting mail SSL certificate…",
        success: "Mail SSL certificate issued",
        error: (e: any) => e?.message || "Failed to issue mail SSL",
      });
      await work;
    } catch {
      // error already toasted by promise helper
    } finally {
      setIssuing(false);
    }
  };

  return (
    <TerminalPanel title="Mail Domain SSL" prompt="$">
      <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2">
        <p className="flex items-start gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
          <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="min-w-0">
            Issue Let&apos;s Encrypt for the mail host <span className="text-foreground">mail.</span> on a customer-owned domain (primary, aliases, addons). Preview and staging hosts are not eligible.
          </span>
        </p>
      </div>
      <div className="p-4 sm:p-5">
        {domains.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No customer-owned domains are available for mail SSL. Map a primary or alias domain to this website first.
          </p>
        ) : (
          <div className="flex items-end gap-3">
            <div className="flex-1 space-y-2">
              <Label>Domain</Label>
              <Select
                items={selectItems(
                  domains,
                  (d) => d.id,
                  (d) => `mail.${d.domain}${d.is_primary ? " (Primary)" : ""}`,
                )}
                value={selectedDomainId}
                onValueChange={setSelectedDomainId}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select a domain" />
                </SelectTrigger>
                <SelectContent>
                  {domains.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      mail.{d.domain}
                      {d.is_primary ? " (Primary)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button onClick={handleIssue} disabled={issuing || !selectedDomainId}>
              {issuing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <ShieldCheck className="h-4 w-4 mr-2" />}
              Issue Mail SSL
            </Button>
          </div>
        )}
      </div>
    </TerminalPanel>
  );
}

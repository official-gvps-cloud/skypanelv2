import React from "react";

import MarketingPageShell from "@/components/MarketingPageShell";

interface PublicLayoutProps {
  children: React.ReactNode;
}

export default function PublicLayout({ children }: PublicLayoutProps) {
  return (
    <MarketingPageShell density="calm">
      {children}
    </MarketingPageShell>
  );
}

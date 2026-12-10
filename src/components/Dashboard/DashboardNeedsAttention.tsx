import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { AlertTriangle } from "lucide-react";

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/components/reui/alert";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { fadeUpItem } from "./motion";

export interface NeedsAttentionItem {
  id: string;
  title: string;
  description: string;
  to: string;
  tone?: "warning" | "destructive";
}

interface DashboardNeedsAttentionProps {
  items: NeedsAttentionItem[];
}

export function DashboardNeedsAttention({ items }: DashboardNeedsAttentionProps) {
  const reduced = usePrefersReducedMotion();
  const preview = items.slice(0, 4);
  if (preview.length === 0) return null;

  return (
    <motion.section variants={fadeUpItem(reduced)} className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
          Needs attention
        </p>
        {items.length > preview.length ? (
          <span className="text-[11px] tabular-nums text-muted-foreground">
            {items.length} items
          </span>
        ) : null}
      </div>
      <div className="space-y-2">
        {preview.map((item) => (
          <Alert
            key={item.id}
            variant={item.tone === "destructive" ? "destructive" : "warning"}
            className="[&_[data-slot=alert-title]]:min-h-0"
          >
            <AlertTriangle />
            <AlertTitle>
              <Link to={item.to} className="hover:underline">
                {item.title}
              </Link>
            </AlertTitle>
            <AlertDescription>{item.description}</AlertDescription>
          </Alert>
        ))}
      </div>
    </motion.section>
  );
}

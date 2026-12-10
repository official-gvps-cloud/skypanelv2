import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { CreditCard } from "lucide-react";

import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/reui/alert";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { Button } from "@/components/ui/button";
import { fadeUpItem } from "./motion";

export interface PayNowReason {
  id: string;
  title: string;
  description: string;
}

interface DashboardPayNowBannerProps {
  reasons: PayNowReason[];
  canManageBilling: boolean;
}

export function DashboardPayNowBanner({
  reasons,
  canManageBilling,
}: DashboardPayNowBannerProps) {
  const reduced = usePrefersReducedMotion();
  if (reasons.length === 0) return null;

  const lead = reasons[0];
  const extra = reasons.length - 1;

  return (
    <motion.div variants={fadeUpItem(reduced)}>
      <Alert variant="warning">
        <CreditCard />
        <AlertTitle>{lead.title}</AlertTitle>
        <AlertDescription>
          <p>{lead.description}</p>
          {extra > 0 ? (
            <p>
              Plus {extra} more billing item{extra === 1 ? "" : "s"} that need
              attention.
            </p>
          ) : null}
        </AlertDescription>
        {canManageBilling ? (
          <AlertAction>
            <Button size="sm" asChild>
              <Link to="/billing">Pay now</Link>
            </Button>
          </AlertAction>
        ) : null}
      </Alert>
    </motion.div>
  );
}

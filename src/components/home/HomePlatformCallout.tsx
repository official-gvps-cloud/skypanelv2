/**
 * App Platform pricing callout for the home "Live catalog" section
 * (adapted from @reui/c-card-17: primary icon tile, title, muted
 * description, primary CTA link — restacked as a full-width strip with a
 * "from price" slot on the right).
 */

import { Link } from "react-router-dom";
import { BoxesIcon, ChevronRightIcon } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";

interface HomePlatformCalloutProps {
  name: string;
  from: string;
}

export function HomePlatformCallout({ name, from }: HomePlatformCalloutProps) {
  return (
    <Card className="w-full border-l-2 border-l-primary/40">
      <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
        <div className="bg-primary rounded-md [&_svg]:text-primary-foreground flex size-11 shrink-0 items-center justify-center [&_svg]:size-5">
          <BoxesIcon aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-foreground text-sm leading-tight font-medium">
            {name}
          </p>
          <p className="text-muted-foreground text-xs leading-relaxed">
            Dedicated Docker hosts — GitHub deploys, Caddy, monthly prepaid.
          </p>
        </div>
        <div className="flex items-center gap-5">
          <p className="text-muted-foreground text-xs">
            From{" "}
            <span className="text-foreground text-lg font-medium tracking-tight tabular-nums">
              {from}/mo
            </span>
          </p>
          <Link
            to="/platform"
            className="text-primary inline-flex items-center gap-1 text-xs font-medium hover:underline"
          >
            Explore
            <ChevronRightIcon
              aria-hidden="true"
              className="size-2.5 shrink-0"
            />
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

export default HomePlatformCallout;

"use client";

import {
  HardDrive,
  ShieldCheck,
  Terminal,
  Wallet,
  Globe2,
  PanelsTopLeft,
  Zap,
  Server,
  Mail,
  KeyRound,
  Activity,
  type LucideIcon,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";

import { IconStack } from "@/components/shared/icon-stack";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BRAND_NAME } from "@/lib/brand";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import {
  HOME_VIEWPORT,
  revealContainer,
  revealItem,
  revealItemSoft,
} from "@/components/home/motion";

type Feature = {
  icon: LucideIcon;
  title: string;
  description: string;
};

type FeatureTab = {
  value: string;
  label: string;
  features: Feature[];
};

/** Adapted from @7ovr/features-4 */
export function HomeFeatures({
  vpsOn,
  hostingOn,
}: {
  vpsOn: boolean;
  hostingOn: boolean;
}) {
  const reduced = usePrefersReducedMotion();
  const container = revealContainer(reduced);
  const item = revealItem(reduced);
  const soft = revealItemSoft(reduced);

  const tabs: FeatureTab[] = [
    {
      value: "compute",
      label: vpsOn ? "Compute" : "Platform",
      features: vpsOn
        ? [
            {
              icon: Server,
              title: "Hourly VPS",
              description:
                "Deploy from the live catalog — root access, full control, prepaid wallet metering.",
            },
            {
              icon: Terminal,
              title: "Browser SSH",
              description:
                "Open a terminal in the console with session controls. No local client required.",
            },
            {
              icon: HardDrive,
              title: "Block storage",
              description:
                "Attach volumes and grow capacity without rebuilding the instance.",
            },
          ]
        : [
            {
              icon: PanelsTopLeft,
              title: "One console",
              description: `Manage organizations, billing, and support from a single ${BRAND_NAME} workspace.`,
            },
            {
              icon: Wallet,
              title: "Prepaid wallet",
              description:
                "Fund once, spend as you go — transparent deductions, exportable history.",
            },
            {
              icon: ShieldCheck,
              title: "Trust layers",
              description:
                "Fraud checks at register/payment plus host-level network protection.",
            },
          ],
    },
    ...(hostingOn
      ? [
          {
            value: "hosting",
            label: "Hosting",
            features: [
              {
                icon: Globe2,
                title: "Enhance sites",
                description:
                  "Managed web hosting with apps, DNS, mailboxes, and SSL in one panel.",
              },
              {
                icon: Mail,
                title: "Email & domains",
                description:
                  "Mailboxes and DNS live beside your sites — not a separate bill.",
              },
              {
                icon: Zap,
                title: "One-click apps",
                description:
                  "WordPress, Joomla, OpenClaw, and more from the installable catalog.",
              },
            ],
          } satisfies FeatureTab,
        ]
      : []),
    {
      value: "ops",
      label: "Operations",
      features: [
        {
          icon: Wallet,
          title: "Transparent billing",
          description:
            "Hourly VPS and hosting from a prepaid wallet — no surprise invoices.",
        },
        {
          icon: KeyRound,
          title: "SSH keys & access",
          description:
            "Manage keys and org roles without juggling separate identity tools.",
        },
        {
          icon: Activity,
          title: "Live activity",
          description:
            "See deploys, power actions, and billing events as they happen.",
        },
      ],
    },
  ];

  const defaultTab = tabs[0]?.value ?? "compute";

  return (
    <motion.section
      id="platform"
      className="flex w-full justify-center border-b border-border bg-background px-6 py-16 text-foreground md:py-24"
      variants={container}
      initial="hidden"
      whileInView="show"
      viewport={HOME_VIEWPORT}
    >
      <div className="mx-auto flex w-full max-w-6xl flex-col items-center">
        <motion.div variants={item} className="max-w-2xl text-center">
          <Badge variant="outline" className="rounded-none">
            Built for operators
          </Badge>
          <h2 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
            Everything you need to ship
          </h2>
          <p className="mt-4 text-muted-foreground">
            {BRAND_NAME} brings compute
            {hostingOn ? ", hosting," : ""} billing, and support together in one
            connected platform.
          </p>
        </motion.div>

        <motion.div variants={item} className="mt-10 w-full">
          <Tabs defaultValue={defaultTab} className="w-full items-center">
            <TabsList variant="raised" className="h-auto flex-wrap justify-center rounded-none p-1">
              {tabs.map((tab) => (
                <TabsTrigger
                  key={tab.value}
                  value={tab.value}
                  className="rounded-none px-4 py-1.5 text-sm"
                >
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>

            {tabs.map((tab) => (
              <TabsContent key={tab.value} value={tab.value} className="mt-8 w-full">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={tab.value}
                    className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
                    variants={container}
                    initial="hidden"
                    animate="show"
                  >
                    {tab.features.map((feature) => {
                      const Icon = feature.icon;
                      return (
                        <motion.div key={feature.title} variants={soft}>
                          <Card className="group h-full gap-4 rounded-none border-l-2 border-l-transparent p-6 transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/40 hover:border-l-primary hover:shadow-lg hover:shadow-primary/5">
                            <div className="transition-transform duration-300 group-hover:scale-[1.03]">
                              <IconStack
                                aria-hidden="true"
                                className="h-20 w-18 text-primary"
                              >
                                <Icon className="size-5 text-primary" />
                              </IconStack>
                            </div>
                            <h3 className="text-base font-semibold">
                              {feature.title}
                            </h3>
                            <p className="text-sm leading-relaxed text-muted-foreground">
                              {feature.description}
                            </p>
                            <p className="mt-auto pt-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                              Included on every plan
                            </p>
                          </Card>
                        </motion.div>
                      );
                    })}
                  </motion.div>
                </AnimatePresence>
              </TabsContent>
            ))}
          </Tabs>
        </motion.div>
      </div>
    </motion.section>
  );
}

export default HomeFeatures;

import type { ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import {
  GlobeIcon,
  LayersIcon,
  MapPin,
  Rocket,
  Server,
  ServerIcon,
  TimerIcon,
  UserPlus,
  WalletIcon,
} from "lucide-react";

import "@/styles/home.css";
import { APP_PLATFORM_NAME, BRAND_NAME } from "@/lib/brand";
import { apiClient } from "@/lib/api";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { useVpsProductStatus, useHostingStatus } from "@/hooks/useHosting";
import { usePlatformStatus } from "@/hooks/usePlatform";
import { SiteTopBar } from "@/components/site/SiteTopBar";
import MarketingFooter from "@/components/MarketingFooter";
import { HomeHeroGlobe, type HomeHeroChip } from "@/components/home/HomeHeroGlobe";
import { HomeHeroHosting } from "@/components/home/HomeHeroHosting";
import { HomeStackStrip } from "@/components/home/HomeStackStrip";
import { HomeStage } from "@/components/home/HomeStage";
import { HomeCatalogRack, type CatalogPlan } from "@/components/home/HomeCatalogRack";
import { HomeConsoleStage } from "@/components/home/HomeConsoleStage";
import { HomeAppArtifact } from "@/components/home/HomeAppArtifact";
import { HomeHowItWorks } from "@/components/home/HomeHowItWorks";
import { HomeStats } from "@/components/home/HomeStats";
import { HomeWriting } from "@/components/home/HomeWriting";
import { HomeFaq } from "@/components/home/HomeFaq";
import { HomeFinalCta } from "@/components/home/HomeFinalCta";
import ServerRackIllustration from "@/components/home/illustrations/ServerRackIllustration";
import { handleHomeScrollerKeydown, scrollHomeToTop } from "@/components/home/homeScroller";

export interface RegionRow {
  id: string;
  label: string;
  country: string;
  status: string;
  site_type: string;
  displayLabel?: string;
  displayCountry?: string;
  capabilities?: string[];
}

const asRecord = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : null;

const parseNumber = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function regionSlug(region: RegionRow, index: number): string {
  const raw = (region.displayLabel || region.label || region.id).toLowerCase();
  const slug = raw.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug || "region"}-${index + 1}`;
}

type FaqItem = {
  question: string;
  answer: string;
  product?: "vps" | "hosting" | "platform";
};

const faqs: FaqItem[] = [
  {
    question: `What is ${APP_PLATFORM_NAME}?`,
    answer: `${APP_PLATFORM_NAME} is a dedicated Docker host with Caddy and GitHub deploys. It is billed monthly from a separate platform wallet, cancel-at-period-end — not hourly VPS metering.`,
    product: "platform",
  },
  {
    question: `How does ${APP_PLATFORM_NAME} billing differ from VPS?`,
    answer: `VPS meters hourly from the prepaid org wallet. ${APP_PLATFORM_NAME} is monthly prepaid on its own platform wallet. Cancel stops at the period end; there is no proration back to the wallet.`,
    product: "platform",
  },
  {
    question: "Do you offer managed web hosting?",
    answer:
      "Yes. Managed web hosting includes websites, email, and DNS on clear monthly plans — choose a plan and you are live.",
    product: "hosting",
  },
  {
    question: "How does VPS billing work?",
    answer:
      "We use a straightforward prepaid wallet system. You add funds to your account with crypto (BTC, ETH, USDC, USDT and more), and we deduct the cost of your active servers on an hourly basis. You only pay for what you use, and there are no surprise bills at the end of the month.",
    product: "vps",
  },
  {
    question: "How does hosting billing work?",
    answer:
      "Hosting is billed monthly from your prepaid wallet. Add funds with crypto, pick a plan, and the monthly fee comes out of that balance.",
    product: "hosting",
  },
  {
    question: "Do I get full root access?",
    answer:
      "Yes! Every VPS comes with full root access, giving you complete control over your server environment to install and configure any software you need.",
    product: "vps",
  },
  {
    question: "Can I host multiple projects and share access with my team?",
    answer:
      "Absolutely. You can create Organizations within your account, invite team members, and assign roles to control what they can view and modify.",
  },
  {
    question: "Do you offer DDoS protection?",
    answer:
      "Yes. DDoS protection is included with every service. It runs on our infrastructure backend to help keep your applications online during attacks.",
    product: "vps",
  },
  {
    question: "Do you support nested virtualization?",
    answer:
      "No, we do not support nested virtualization (nested KVM) on our platform at this time. Our infrastructure is optimized for direct workloads and containerization rather than running hypervisors within our VMs.",
    product: "vps",
  },
  {
    question: "What is egress billing and how does it work?",
    answer:
      "Egress is the outbound network data sent from your VPS to the internet. We use a prepaid credit model: you purchase egress credit packs in advance, and usage is deducted hourly so costs stay predictable.",
    product: "vps",
  },
  {
    question: "What happens if my egress credits run out?",
    answer:
      "When your organization's egress credit balance reaches zero, your VPS instances may be suspended to prevent unbilled network usage. You'll receive notifications before your balance runs low.",
    product: "vps",
  },
];

export default function Homepage() {
  const { formatCatalogHourly, formatCatalogMonthly } = useMoneyFormat();
  const [regionCount, setRegionCount] = useState(0);
  const [regions, setRegions] = useState<RegionRow[]>([]);
  const [lowestPrice, setLowestPrice] = useState<number | null>(null);
  const [hostingLowestPrice, setHostingLowestPrice] = useState<number | null>(null);
  const [platformLowestPrice, setPlatformLowestPrice] = useState<number | null>(null);
  const [vpsPlans, setVpsPlans] = useState<CatalogPlan[]>([]);

  const { data: vpsStatus } = useVpsProductStatus();
  const { data: hostingStatus } = useHostingStatus();
  const { data: platformStatus } = usePlatformStatus();
  const vpsProductEnabled = vpsStatus?.enabled === true;
  const hostingEnabled = hostingStatus?.enabled === true;
  const platformEnabled = platformStatus?.enabled === true;
  const hourlyFrom =
    vpsProductEnabled && lowestPrice != null ? formatCatalogHourly(lowestPrice) : null;

  useEffect(() => {
    const pane = document.querySelector<HTMLElement>("[data-home-scroller]");
    pane?.focus({ preventScroll: true });
    window.addEventListener("keydown", handleHomeScrollerKeydown);
    return () => window.removeEventListener("keydown", handleHomeScrollerKeydown);
  }, []);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const regionPromise = vpsProductEnabled
        ? apiClient.get<{ success?: boolean; regions?: any[]; count?: number }>(
            "/pricing/public-regions",
          )
        : Promise.resolve(null);
      const vpsPromise = vpsProductEnabled
        ? apiClient.get<{ enabled?: boolean; plans?: any[] }>("/pricing/vps")
        : Promise.resolve(null);
      const hostingPromise = hostingEnabled
        ? apiClient.get<{ enabled?: boolean; plans?: any[] }>("/pricing/hosting")
        : Promise.resolve(null);
      const platformPromise = platformEnabled
        ? apiClient.get<{ enabled?: boolean; plans?: any[] }>("/pricing/platform")
        : Promise.resolve(null);

      const [regResult, priceResult, hostingResult, platformResult] =
        await Promise.allSettled([regionPromise, vpsPromise, hostingPromise, platformPromise]);

      if (!mounted) return;

      if (!vpsProductEnabled) {
        setRegions([]);
        setRegionCount(0);
        setLowestPrice(null);
        setVpsPlans([]);
      } else if (regResult.status === "fulfilled" && regResult.value) {
        const regData = regResult.value;
        if (regData?.success === true) {
          const regionList = regData.regions;
          if (Array.isArray(regionList) && regionList.length > 0) {
            setRegions(regionList as RegionRow[]);
            setRegionCount(regionList.length);
          } else {
            const c = parseNumber(regData.count);
            if (c !== null && c > 0) setRegionCount(c);
          }
        }
      }

      if (vpsProductEnabled && priceResult.status === "fulfilled" && priceResult.value) {
        const plans = priceResult.value.plans;
        if (Array.isArray(plans)) {
          const sorted = plans
            .map((p) => {
              const rec = asRecord(p);
              const monthly =
                parseNumber(rec?.price_monthly) ??
                ((parseNumber(rec?.base_price) ?? 0) +
                  (parseNumber(rec?.markup_price) ?? 0));
              const hourly =
                parseNumber(rec?.price_hourly) ??
                (Number.isFinite(monthly) && monthly > 0 ? monthly / 730 : null);
              return { plan: p, monthly, hourly };
            })
            .filter((v) => Number.isFinite(v.monthly) && v.monthly > 0)
            .sort((a, b) => a.monthly - b.monthly);
          if (sorted.length > 0) {
            const cheapest = sorted[0];
            setLowestPrice(
              cheapest.hourly != null && Number.isFinite(cheapest.hourly)
                ? cheapest.hourly
                : cheapest.monthly / 730,
            );
            setVpsPlans(
              sorted.slice(0, 6).map(({ plan, hourly }) => {
                const rec = asRecord(plan);
                return {
                  id: String(rec?.id ?? rec?.name ?? crypto.randomUUID()),
                  name: String(rec?.name ?? "VPS"),
                  price_hourly: hourly,
                  specifications: asRecord(rec?.specifications),
                };
              }),
            );
          }
        }
      }

      if (!hostingEnabled) {
        setHostingLowestPrice(null);
      } else if (hostingResult.status === "fulfilled") {
        const hostingData = hostingResult.value;
        if (Array.isArray(hostingData?.plans) && hostingData.plans.length > 0) {
          const sorted = [...hostingData.plans]
            .map((p) => {
              const rec = asRecord(p);
              const price =
                parseNumber(rec?.price_monthly) ??
                parseNumber(rec?.monthly_price) ??
                parseNumber(rec?.price) ??
                0;
              return { plan: p, price };
            })
            .filter((v) => Number.isFinite(v.price) && v.price > 0)
            .sort((a, b) => a.price - b.price);
          if (sorted.length > 0) {
            setHostingLowestPrice(sorted[0].price);
          }
        }
      }

      if (!platformEnabled) {
        setPlatformLowestPrice(null);
      } else if (platformResult.status === "fulfilled") {
        const platformData = platformResult.value;
        if (Array.isArray(platformData?.plans) && platformData.plans.length > 0) {
          const sorted = [...platformData.plans]
            .map((p) => parseNumber(asRecord(p)?.price_monthly) ?? 0)
            .filter((v) => Number.isFinite(v) && v > 0)
            .sort((a, b) => a - b);
          if (sorted.length > 0) {
            setPlatformLowestPrice(sorted[0]);
          }
        }
      }
    };
    void load();
    return () => {
      mounted = false;
    };
  }, [vpsProductEnabled, hostingEnabled, platformEnabled]);

  const heroRegions = useMemo(
    () =>
      regions.map((r) => ({
        id: r.id,
        label: r.label,
        country: r.country,
        status: r.status,
        site_type: r.site_type,
        displayLabel: r.displayLabel,
        displayCountry: r.displayCountry,
        capabilities: r.capabilities,
      })),
    [regions],
  );

  const heroCopy = useMemo(() => {
    const products: string[] = [];
    if (vpsProductEnabled) products.push("VPS");
    if (hostingEnabled) products.push("Enhance hosting");
    if (platformEnabled) products.push(APP_PLATFORM_NAME);

    const vpsHeadline: ReactNode = (
      <>
        Deploy once.
        <br />
        Meter what you <span className="font-light italic">run</span>.
      </>
    );
    const hostingHeadline: ReactNode = (
      <>
        Web hosting
        <br />
        that just <span className="font-light italic">works</span>.
      </>
    );
    const platformHeadline: ReactNode = (
      <>
        Dedicated
        <br />
        Docker hosts.
      </>
    );

    const marquee: string[] = [];
    if (vpsProductEnabled) {
      marquee.push("VPS", "full root", "browser SSH", "hourly metering", "global regions");
    }
    if (hostingEnabled) {
      marquee.push("Enhance hosting", "monthly billing", "sites and mail");
    }
    if (platformEnabled) {
      marquee.push(APP_PLATFORM_NAME, "GitHub deploys");
    }
    marquee.push("prepaid wallet");

    const chips: HomeHeroChip[] = [];
    if (vpsProductEnabled && regionCount > 0) {
      chips.push({ label: `${regionCount} regions online`, live: true });
    }
    if (vpsProductEnabled && hourlyFrom) {
      chips.push({ label: `from ${hourlyFrom}/hr` });
    }
    if (vpsProductEnabled) {
      chips.push({ label: "~45s to root" });
    }
    chips.push({ label: "prepaid wallet" });
    if (platformEnabled && !vpsProductEnabled && !hostingEnabled) {
      chips.push({ label: "monthly prepaid" }, { label: "cancel at period end" });
    }

    const vpsSecondary = { label: "View regions", href: "/regions" };
    const hostingSecondary = { label: "See hosting plans", href: "/web-hosting" };
    const platformSecondary = { label: `Explore ${APP_PLATFORM_NAME}`, href: "/platform" };

    if (products.length >= 2) {
      const list =
        products.length === 2
          ? `${products[0]} and ${products[1]}`
          : `${products[0]}, ${products[1]}, and ${products[2]}`;
      return {
        headline: vpsProductEnabled ? vpsHeadline : hostingEnabled ? hostingHeadline : platformHeadline,
        subcopy: `Deploy ${list} from one ${BRAND_NAME} console.`,
        cta: "Start Building",
        secondaryCta: vpsProductEnabled ? vpsSecondary : hostingEnabled ? hostingSecondary : platformSecondary,
        showGlobe: vpsProductEnabled,
        heroArt: hostingEnabled && !vpsProductEnabled ? ("hosting" as const) : null,
        chips,
        marquee,
      };
    }
    if (vpsProductEnabled) {
      return {
        headline: vpsHeadline,
        subcopy: `Spin up root-access VPS in seconds across ${regionCount}+ regions. Hourly metering from a prepaid wallet.`,
        cta: "Deploy a VPS",
        secondaryCta: vpsSecondary,
        showGlobe: true,
        heroArt: null,
        chips,
        marquee,
      };
    }
    if (hostingEnabled) {
      return {
        headline: hostingHeadline,
        subcopy: `Websites, email, and DNS on managed infrastructure from ${BRAND_NAME}. Free SSL, backups, and one-click apps, billed monthly from a prepaid wallet.`,
        cta: "Launch hosting",
        secondaryCta: hostingSecondary,
        showGlobe: false,
        heroArt: "hosting" as const,
        chips: [
          { label: "No contracts" },
          { label: "Prepaid wallet" },
          { label: "Cancel anytime" },
        ],
        marquee,
      };
    }
    if (platformEnabled) {
      return {
        headline: platformHeadline,
        subcopy: `${APP_PLATFORM_NAME} is a dedicated Docker host with Caddy and GitHub deploys — monthly prepaid, cancel at period end.`,
        cta: `Open ${APP_PLATFORM_NAME}`,
        secondaryCta: platformSecondary,
        showGlobe: false,
        heroArt: null,
        chips,
        marquee,
      };
    }
    return {
      headline: (
        <>
          One console.
          <br />
          Your workspace.
        </>
      ),
      subcopy: `Organizations, billing, and support on ${BRAND_NAME}.`,
      cta: "Create account",
      secondaryCta: null,
      showGlobe: false,
      heroArt: null,
      chips,
      marquee,
    };
  }, [vpsProductEnabled, hostingEnabled, platformEnabled, regionCount, hourlyFrom]);

  const howSteps = useMemo(() => {
    const productCount =
      Number(vpsProductEnabled) + Number(hostingEnabled) + Number(platformEnabled);

    if (productCount > 1) {
      return [
        {
          icon: UserPlus,
          title: "Create your account",
          copy: "Sign up in under a minute — no sales call required.",
        },
        {
          icon: Server,
          title: "Fund a wallet",
          copy: [
            vpsProductEnabled || hostingEnabled ? "Prepaid org wallet" : null,
            platformEnabled ? `${APP_PLATFORM_NAME} on the same wallet` : null,
          ]
            .filter(Boolean)
            .join("; ") + ".",
        },
        {
          icon: MapPin,
          title: "Pick a product",
          copy: `Choose ${(() => {
            const names = [
              vpsProductEnabled ? "hourly VPS" : null,
              hostingEnabled ? "Enhance hosting" : null,
              platformEnabled ? APP_PLATFORM_NAME : null,
            ].filter((name): name is string => Boolean(name));
            if (names.length <= 1) return names[0] ?? "a product";
            if (names.length === 2) return `${names[0]} or ${names[1]}`;
            return `${names.slice(0, -1).join(", ")}, or ${names[names.length - 1]}`;
          })()}.`,
        },
        {
          icon: Rocket,
          title: "Deploy",
          copy: "Go live from the same console.",
        },
      ];
    }
    if (vpsProductEnabled) {
      return [
        {
          icon: UserPlus,
          title: "Create your account",
          copy: "Sign up in under a minute — no sales call required.",
        },
        {
          icon: MapPin,
          title: "Pick a region",
          copy: "Choose from every datacenter enabled on the platform.",
        },
        {
          icon: Server,
          title: "Choose a VPS",
          copy: "Pick a size from the live catalog and attach storage if needed.",
        },
        {
          icon: Rocket,
          title: "Deploy",
          copy: "Up and running with root access in about 45 seconds.",
        },
      ];
    }
    if (hostingEnabled) {
      return [
        {
          icon: UserPlus,
          title: "Create your account",
          copy: "Sign up and fund a prepaid wallet.",
        },
        {
          icon: Server,
          title: "Choose a plan",
          copy: "Pick from the live hosting catalog.",
        },
        {
          icon: MapPin,
          title: "Configure",
          copy: "Set the domain, apps, and mailboxes.",
        },
        {
          icon: Rocket,
          title: "Launch",
          copy: "Your site goes live from the console.",
        },
      ];
    }
    if (platformEnabled) {
      return [
        {
          icon: UserPlus,
          title: "Create your account",
          copy: "Sign up and fund the platform wallet.",
        },
        {
          icon: MapPin,
          title: "Pick a plan and region",
          copy: "Choose a dedicated host size from the live catalog.",
        },
        {
          icon: Server,
          title: "Provision",
          copy: "The host boots with Docker, Caddy, and the agent.",
        },
        {
          icon: Rocket,
          title: "Deploy apps",
          copy: "Push from GitHub or install from the store.",
        },
      ];
    }
    return [
      {
        icon: UserPlus,
        title: "Create account",
        copy: "Sign up in under a minute.",
      },
      {
        icon: Server,
        title: "Add a workspace",
        copy: "Organize teams and projects.",
      },
      {
        icon: MapPin,
        title: "Invite your team",
        copy: "Assign roles and permissions.",
      },
      {
        icon: Rocket,
        title: "Manage billing",
        copy: "One prepaid wallet, full visibility.",
      },
    ];
  }, [vpsProductEnabled, hostingEnabled, platformEnabled]);

  const visibleFaqs = useMemo(() => {
    const products: string[] = [];
    if (vpsProductEnabled) products.push("hourly VPS");
    if (hostingEnabled) products.push("Enhance-backed web hosting");
    if (platformEnabled) {
      products.push(`${APP_PLATFORM_NAME} — dedicated Docker app servers`);
    }
    const lineup =
      products.length === 0
        ? "organizations, billing, and support"
        : products.length === 1
          ? products[0]
          : products.length === 2
            ? `${products[0]} and ${products[1]}`
            : `${products[0]}, ${products[1]}, and ${products[2]}`;

    const intro: FaqItem = {
      question: `What exactly is ${BRAND_NAME}?`,
      answer: `${BRAND_NAME} is a cloud console for ${lineup}. You pick what you need from one account.`,
    };

    return [
      intro,
      ...faqs.filter((faq) => {
        if (faq.product === "hosting" && !hostingEnabled) return false;
        if (faq.product === "vps" && !vpsProductEnabled) return false;
        if (faq.product === "platform" && !platformEnabled) return false;
        return true;
      }),
    ];
  }, [vpsProductEnabled, hostingEnabled, platformEnabled]);

  const stats = useMemo(() => {
    const tiles: Array<{
      value: string;
      label: string;
      context: string;
      icon: typeof GlobeIcon;
    }> = [];

    if (vpsProductEnabled) {
      tiles.push({
        value: `${regionCount}+`,
        label: "Regions available to deploy",
        context: "Live",
        icon: GlobeIcon,
      });
      tiles.push({
        value: lowestPrice != null ? formatCatalogHourly(lowestPrice) : "—",
        label: "VPS from (hourly)",
        context: "Per-hour",
        icon: ServerIcon,
      });
    }

    if (hostingEnabled) {
      tiles.push({
        value:
          hostingLowestPrice != null
            ? formatCatalogMonthly(hostingLowestPrice)
            : "—",
        label: "Hosting from (monthly)",
        context: "Per-month",
        icon: LayersIcon,
      });
    }

    if (platformEnabled && tiles.length < 3) {
      tiles.push({
        value:
          platformLowestPrice != null
            ? formatCatalogMonthly(platformLowestPrice)
            : "—",
        label: `${APP_PLATFORM_NAME} from`,
        context: "Per-month",
        icon: ServerIcon,
      });
    }

    tiles.push({
      value: "Wallet",
      label:
        hostingEnabled && !vpsProductEnabled
          ? "Prepaid — monthly from the wallet"
          : "Prepaid — pay while you run",
      context: "Org balance",
      icon: WalletIcon,
    });

    if (vpsProductEnabled && tiles.length < 4) {
      tiles.push({
        value: "~45s",
        label: "Typical VPS provision",
        context: "To root",
        icon: TimerIcon,
      });
    }

    if (hostingEnabled && !vpsProductEnabled && tiles.length < 4) {
      tiles.push({
        value: "Enhance",
        label: "Sites, mail, and DNS",
        context: "Included",
        icon: LayersIcon,
      });
    }

    if (tiles.length < 4) {
      tiles.push({
        value: "1-3 seconds",
        label: "Account to first deploy",
        context: "Self-serve",
        icon: TimerIcon,
      });
    }

    return tiles.slice(0, 4);
  }, [
    regionCount,
    vpsProductEnabled,
    hostingEnabled,
    platformEnabled,
    lowestPrice,
    hostingLowestPrice,
    platformLowestPrice,
    formatCatalogHourly,
    formatCatalogMonthly,
  ]);

  const platformPricing =
    platformEnabled && platformLowestPrice != null
      ? {
          name: APP_PLATFORM_NAME,
          from: formatCatalogMonthly(platformLowestPrice),
        }
      : null;

  const stackMarks = useMemo(() => {
    const marks: string[] = [];
    if (hostingEnabled) marks.push("Enhance");
    marks.push("Crypto", "cPFence");
    return marks;
  }, [hostingEnabled]);

  const consoleRows = useMemo(
    () =>
      regions.slice(0, 4).map((region, index) => ({
        name: regionSlug(region, index),
        status: "running",
        spec: region.country || "compute",
      })),
    [regions],
  );

  return (
    <div className="storefront relative flex h-[calc(100svh-var(--announcement-banner-height,0px))] flex-col bg-background text-foreground">
      <SiteTopBar />

      {/* Negative top margin slides the scroller (and the hero's grid/bloom
          textures) up behind the floating nav card; the hero sections pad
          themselves back down by the same var so copy stays centered. */}
      <div className="min-h-0 flex-1 overflow-hidden -mt-[var(--topbar-height,5rem)]">
        <div
          data-home-scroller
          tabIndex={-1}
          className="h-full bg-background outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
          style={{
            position: "relative",
            width: "100%",
            height: "100%",
            overflow: "auto",
            overscrollBehavior: "contain",
            containerType: "size",
          }}
        >
          <main className="flex flex-col bg-background">
        {heroCopy.heroArt === "hosting" ? (
          <HomeHeroHosting
            headline={heroCopy.headline}
            subcopy={heroCopy.subcopy}
            ctaLabel={heroCopy.cta}
            secondaryCta={heroCopy.secondaryCta}
            chips={heroCopy.chips}
            marquee={heroCopy.marquee}
            priceFrom={
              hostingLowestPrice != null ? formatCatalogMonthly(hostingLowestPrice) : null
            }
          />
        ) : (
          <HomeHeroGlobe
            regions={heroRegions}
            headline={heroCopy.headline}
            subcopy={heroCopy.subcopy}
            ctaLabel={heroCopy.cta}
            secondaryCta={heroCopy.secondaryCta}
            showGlobe={heroCopy.showGlobe}
            chips={heroCopy.chips}
            marquee={heroCopy.marquee}
          />
        )}

        <HomeStackStrip marks={stackMarks} />

        {vpsProductEnabled && vpsPlans.length > 0 ? (
          <HomeStage
            kicker="VPS"
            title="Hourly servers. Live catalog."
            sentence="Root, browser SSH, and prepaid metering — pick a size and go."
            ctaLabel="See VPS plans"
            ctaHref="/cloud"
          >
            <HomeCatalogRack plans={vpsPlans} formatHourly={formatCatalogHourly} />
          </HomeStage>
        ) : null}

        {hostingEnabled ? (
          <HomeStage
            kicker="Enhance hosting"
            title="Sites, mail, and DNS."
            sentence="Enhance-backed hosting in the same console — billed monthly from the wallet."
            ctaLabel="See hosting plans"
            ctaHref="/web-hosting"
            flip
          >
            <div className="home-stage-frame relative overflow-hidden p-6 sm:p-8">
              {hostingLowestPrice != null ? (
                <p className="storefront-kicker absolute top-5 right-5 z-10 text-muted-foreground">
                  from {formatCatalogMonthly(hostingLowestPrice)}/mo
                </p>
              ) : null}
              <ServerRackIllustration className="mx-auto max-w-lg" />
            </div>
          </HomeStage>
        ) : null}

        {platformEnabled ? (
          <HomeStage
            kicker={APP_PLATFORM_NAME}
            title="Dedicated Docker hosts."
            sentence="GitHub deploys, Caddy, monthly prepaid. Cancel at period end."
            ctaLabel={`Explore ${APP_PLATFORM_NAME}`}
            ctaHref="/platform"
          >
            <HomeAppArtifact />
          </HomeStage>
        ) : null}

        {vpsProductEnabled ? (
          <HomeStage
            kicker="Client area"
            title="One operator surface."
            sentence="Organizations, wallets, and fleet controls live together — no extra panel to buy."
            ctaLabel="Create account"
            ctaHref="/register"
            flip
          >
            <HomeConsoleStage
              regionCount={regionCount}
              hourlyFrom={hourlyFrom}
              rows={consoleRows}
            />
          </HomeStage>
        ) : null}

        <HomeHowItWorks steps={howSteps} />

          <HomeStats stats={stats} platform={platformPricing} />

        <HomeWriting />

        <HomeFaq faqs={visibleFaqs} />

            <HomeFinalCta ctaLabel={heroCopy.cta} />
          </main>
          <MarketingFooter onBackToTop={scrollHomeToTop} />
        </div>
      </div>
    </div>
  );
}

import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight } from "lucide-react";

import MarketingPageShell from "@/components/MarketingPageShell";
import { CountryFlag } from "@/components/regions/countryFlags";
import { RegionGlobeCanvas } from "@/components/regions/RegionGlobeCanvas";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { usePublicRegions, type PublicRegion } from "@/hooks/usePublicRegions";
import { getRegionCoords } from "@/lib/regionCoordinates";
import {
  CONTINENT_LABELS,
  continentForCountry,
  regionCityName,
  regionDisplayCountry,
  regionDisplayName,
  type RegionContinent,
} from "@/lib/regionMeta";
import { cn } from "@/lib/utils";
import {
  HOME_EASE,
  HOME_VIEWPORT,
  heroFadeUp,
  homeSpringSoft,
  revealContainer,
  revealItem,
} from "@/components/home/motion";

const DEPLOY_PATH = (regionId: string) =>
  `/vps?create=1&region=${encodeURIComponent(regionId)}`;

function sortRegions(regions: PublicRegion[]): PublicRegion[] {
  return [...regions].sort((a, b) =>
    regionDisplayName(a).localeCompare(regionDisplayName(b)),
  );
}

const CITY_TITLE_MAX_PX = 72;
const CITY_TITLE_MIN_PX = 28;

function useFitCityTitle(name: string) {
  const ref = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.fontSize = `${CITY_TITLE_MAX_PX}px`;
      let size = CITY_TITLE_MAX_PX;
      while (el.scrollWidth > el.clientWidth && size > CITY_TITLE_MIN_PX) {
        size -= 2;
        el.style.fontSize = `${size}px`;
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [name]);

  return ref;
}

function FitCityTitle({
  name,
  reduced,
}: {
  name: string;
  reduced: boolean;
}) {
  const ref = useFitCityTitle(name);
  return (
    <motion.h1
      ref={ref}
      initial={reduced ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduced ? undefined : { opacity: 0, y: -12 }}
      transition={{ duration: 0.45, ease: HOME_EASE }}
      className="w-full text-5xl font-medium leading-none tracking-tight whitespace-nowrap sm:text-6xl lg:text-7xl"
    >
      {name}
    </motion.h1>
  );
}

export default function Regions() {
  const reduced = usePrefersReducedMotion();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { data: regions = [], isLoading, isError, error } = usePublicRegions();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const sorted = useMemo(() => sortRegions(regions), [regions]);

  const selected = useMemo(
    () => regions.find((region) => region.id === selectedId) ?? null,
    [regions, selectedId],
  );

  const handleSelect = useCallback((regionId: string) => {
    setSelectedId(regionId);
  }, []);

  const handleDeploy = useCallback(
    (regionId: string) => {
      const path = DEPLOY_PATH(regionId);
      if (isAuthenticated) {
        navigate(path);
        return;
      }
      sessionStorage.setItem("postLoginRedirect", path);
      navigate("/register");
    },
    [isAuthenticated, navigate],
  );

  const targetLatLng = useMemo(() => {
    if (!selected) return null;
    const coords = getRegionCoords(selected.id);
    return coords ? { lat: coords.lat, lng: coords.lng } : null;
  }, [selected]);

  const continentsPresent = useMemo(() => {
    const set = new Set<RegionContinent>();
    for (const region of regions) {
      set.add(continentForCountry(region.country));
    }
    return (Object.keys(CONTINENT_LABELS) as RegionContinent[]).filter((key) =>
      set.has(key),
    );
  }, [regions]);

  const selectedCity = selected ? regionCityName(selected) : null;
  const fadeUp = reduced
    ? { hidden: { opacity: 1, y: 0 }, show: { opacity: 1, y: 0 } }
    : heroFadeUp;

  return (
    <MarketingPageShell background="aurora">
      <section className="relative min-h-[min(88vh,900px)] overflow-x-clip pt-[calc(72px+var(--topbar-height,5rem))]">
        <div className="home-orb home-orb--1 opacity-60" aria-hidden />
        <div className="home-orb home-orb--2 opacity-40" aria-hidden />

        <div className="relative mx-auto flex min-h-[calc(min(88vh,900px)-72px-var(--topbar-height,5rem))] max-w-[1600px] flex-col lg:flex-row lg:items-start">
          <div className="relative order-2 z-10 flex w-full flex-col justify-between gap-8 px-4 py-8 sm:px-6 lg:order-1 lg:max-w-[440px] lg:min-h-[calc(min(88vh,900px)-72px-var(--topbar-height,5rem))] lg:shrink-0 lg:py-12 xl:px-10">
            <motion.div
              initial={reduced ? false : "hidden"}
              animate="show"
              variants={{
                hidden: {},
                show: { transition: { staggerChildren: 0.08, delayChildren: 0.06 } },
              }}
              className="sticky top-[calc(var(--announcement-banner-height,0px)+var(--topbar-height,5rem))] z-20 -mx-4 border-b border-border/40 bg-background/90 px-4 py-4 backdrop-blur-md sm:-mx-6 sm:px-6 lg:static lg:z-auto lg:mx-0 lg:border-0 lg:bg-transparent lg:px-0 lg:py-0 lg:backdrop-blur-none"
            >
              <motion.p
                variants={fadeUp}
                className="font-mono text-[10px] uppercase tracking-[0.2em] text-primary"
              >
                Global network
              </motion.p>
              <div className="mt-3 flex h-[4.5rem] items-end overflow-hidden">
                <AnimatePresence mode="wait">
                  <FitCityTitle
                    key={selectedCity ?? (isLoading ? "loading" : "idle")}
                    name={selectedCity ?? (isLoading ? "Loading" : "Pick a city")}
                    reduced={reduced}
                  />
                </AnimatePresence>
              </div>
              <motion.p
                variants={fadeUp}
                className="mt-3 max-w-sm text-base text-muted-foreground"
              >
                Every datacenter we sell, on every continent we cover. Deploy an
                hourly-billed VPS in the city closest to your users.
              </motion.p>

              <motion.div variants={fadeUp} className="mt-6 flex flex-wrap items-end gap-4">
                <Button
                  size="lg"
                  className="h-12 px-6 home-btn-glow"
                  disabled={!selected}
                  onClick={() => selected && handleDeploy(selected.id)}
                >
                  Deploy{selectedCity ? ` in ${selectedCity}` : ""}
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
                <Button size="lg" variant="outline" className="h-12 px-6" asChild>
                  <Link to="/pricing">View pricing</Link>
                </Button>
              </motion.div>
              <motion.p
                variants={fadeUp}
                className="mt-3 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"
              >
                {regions.length} regions
                {continentsPresent.length > 0
                  ? ` · ${continentsPresent.length} continents`
                  : ""}
                {" "}· billed hourly
              </motion.p>
            </motion.div>

            <div className="rounded-lg border-l-2 border-l-primary/40 bg-card/40 lg:max-h-[min(42vh,380px)] lg:overflow-y-auto">
              {isLoading && (
                <div>
                  {Array.from({ length: 10 }).map((_, i) => (
                    <div
                      key={i}
                      className="flex h-12 items-center gap-3 border-b border-border/40 px-3"
                    >
                      <span className="size-5 shrink-0 bg-muted/60" />
                      <span className="h-3 flex-1 bg-muted/50" />
                      <span className="h-3 w-10 shrink-0 bg-muted/40" />
                    </div>
                  ))}
                </div>
              )}
              {isError && (
                <p className="p-4 text-sm text-muted-foreground">
                  {error instanceof Error ? error.message : "Failed to load regions"}
                </p>
              )}
              {!isLoading && !isError && (
                <div>
                  {sorted.map((region) => (
                    <CityRow
                      key={region.id}
                      region={region}
                      selected={selected?.id === region.id}
                      hovered={hoveredId === region.id}
                      reduced={reduced}
                      onSelect={() => handleSelect(region.id)}
                      onHover={setHoveredId}
                      onDeploy={() => handleDeploy(region.id)}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="relative order-1 h-[280px] min-h-[280px] flex-1 overflow-hidden lg:order-2 lg:h-[calc(min(88vh,900px)-72px)] lg:min-h-[calc(min(88vh,900px)-72px)] lg:max-h-[calc(min(88vh,900px)-72px)]">
            <RegionGlobeCanvas
              regions={regions}
              reduced={reduced}
              interactive
              size="fit"
              selectedId={selected?.id ?? null}
              hoveredId={hoveredId}
              targetLatLng={targetLatLng}
              onSelect={handleSelect}
              onHover={setHoveredId}
            />
          </div>
        </div>
      </section>

      <motion.section
        className="flex w-full justify-center px-6 pb-20"
        variants={revealContainer(reduced)}
        initial="hidden"
        whileInView="show"
        viewport={HOME_VIEWPORT}
      >
        <motion.div
          variants={revealItem(reduced)}
          className="relative mx-auto w-full max-w-3xl overflow-hidden rounded-lg border border-border border-l-2 border-l-primary bg-muted/30 px-6 py-14 text-center sm:px-10"
        >
          {!reduced && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 home-banner__sweep opacity-50"
            />
          )}
          <p className="relative font-mono text-[10px] uppercase tracking-[0.2em] text-primary">
            Deploy
          </p>
          <h2 className="relative mt-3 text-3xl font-medium tracking-tight">
            {selectedCity
              ? `Start in ${selectedCity}`
              : "Pick a city, then deploy"}
          </h2>
          <p className="relative mx-auto mt-3 max-w-md text-sm text-muted-foreground">
            Pick any city above and deploy from the catalog — GPU, premium CPU,
            and block storage are marked per datacenter. Only admin-enabled
            regions are listed.
          </p>
          <div className="relative mt-8 flex flex-wrap justify-center gap-3">
            <Button
              size="lg"
              className="h-12 px-7"
              disabled={!selected}
              onClick={() => selected && handleDeploy(selected.id)}
            >
              Deploy{selectedCity ? ` in ${selectedCity}` : ""}
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
            <Button size="lg" variant="outline" className="h-12 px-7" asChild>
              <Link to="/pricing">View pricing</Link>
            </Button>
          </div>
        </motion.div>
      </motion.section>
    </MarketingPageShell>
  );
}

function CityRow({
  region,
  selected,
  hovered,
  reduced,
  onSelect,
  onHover,
  onDeploy,
}: {
  region: PublicRegion;
  selected: boolean;
  hovered: boolean;
  reduced: boolean;
  onSelect: () => void;
  onHover: (id: string | null) => void;
  onDeploy: () => void;
}) {
  return (
    <motion.div
      layout={!reduced ? "position" : false}
      transition={homeSpringSoft}
      onMouseEnter={() => onHover(region.id)}
      onMouseLeave={() => onHover(null)}
      className={cn(
        "relative border-b border-border/40",
        !selected && hovered && "bg-muted/50",
      )}
    >
      {!reduced && selected && (
        <motion.span
          layoutId="regions-active-row"
          className="absolute inset-0 bg-primary/10"
          transition={homeSpringSoft}
        />
      )}
      {reduced && selected && (
        <span className="absolute inset-0 bg-primary/10" />
      )}
      <button
        type="button"
        onClick={onSelect}
        onFocus={() => onHover(region.id)}
        onBlur={() => onHover(null)}
        className="relative z-10 flex w-full items-center gap-3 px-3 py-2.5 text-left"
      >
        <CountryFlag country={region.country || regionDisplayCountry(region)} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">
          {regionCityName(region)}
        </span>
        <span className="max-w-[8.5rem] shrink-0 truncate text-right text-xs text-muted-foreground">
          {regionDisplayCountry(region)}
        </span>
      </button>
      <AnimatePresence initial={false}>
        {selected && (
          <motion.div
            key="city-expand"
            initial={reduced ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduced ? undefined : { height: 0, opacity: 0 }}
            transition={{ duration: reduced ? 0.01 : 0.28, ease: HOME_EASE }}
            className="relative z-10 overflow-hidden"
          >
            <div className="flex flex-wrap items-center gap-2 px-3 pb-2.5 pl-[2.75rem]">
              <Button
                size="sm"
                className="h-7 px-2.5"
                onClick={onDeploy}
              >
                Deploy here
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

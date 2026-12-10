import { cn } from "@/lib/utils";

const FULL_WIDTH_TAB_COLS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-3",
  4: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4",
  5: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5",
  6: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6",
  7: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-7",
  8: "grid-cols-2 sm:grid-cols-4 lg:grid-cols-8",
  9: "grid-cols-2 sm:grid-cols-4 lg:grid-cols-9",
};

/** Full-width tab bar — stays w-full at every breakpoint (no lg:inline-grid shrink). */
export function fullWidthTabsListClass(cols: number, className?: string): string {
  const colClass = FULL_WIDTH_TAB_COLS[cols] ?? FULL_WIDTH_TAB_COLS[3];
  return cn("grid w-full", colClass, className);
}

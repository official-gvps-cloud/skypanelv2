import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Tabs as TabsPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

function Tabs({
  className,
  orientation = "horizontal",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      className={cn(
        "group/tabs flex gap-2 data-horizontal:flex-col",
        className
      )}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  "group/tabs-list inline-flex w-fit items-center justify-center rounded-md p-[3px] text-muted-foreground group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col data-[variant=line]:rounded-none",
  {
    variants: {
      variant: {
        default: "bg-muted",
        line: "gap-1 bg-transparent",
        // "raised" — admin section tab bars only. Muted track, active
        // trigger lifts to bg-background with a shadow (ReUI segmented
        // control language) instead of the solid bg-primary fill of
        // "default". Colors resolve from theme tokens (--muted,
        // --background, --primary) so /admin#theme preset switches
        // restyle these bars automatically.
        raised: "gap-1 bg-muted",
      },
      // "default" pins the list at h-8 (32px) — correct for plain-text
      // triggers. "comfortable" drops that fixed height for triggers that
      // carry an icon and/or a count badge alongside the label (e.g. the
      // Dashboard fleet tabs, the public Pricing product tabs) so the row
      // grows to fit its content instead of clipping it.
      size: {
        default: "group-data-horizontal/tabs:h-8",
        comfortable: "group-data-horizontal/tabs:h-auto",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function TabsList({
  className,
  variant = "default",
  size = "default",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      data-size={size}
      className={cn(tabsListVariants({ variant, size }), className)}
      {...props}
    />
  )
}

function TabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap text-foreground/60 transition-all group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 dark:text-muted-foreground dark:hover:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-sm group-data-[variant=line]/tabs-list:data-active:shadow-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-active:bg-transparent dark:group-data-[variant=line]/tabs-list:data-active:border-transparent dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent",
        "group-data-[variant=default]/tabs-list:data-active:border-primary group-data-[variant=default]/tabs-list:data-active:bg-primary group-data-[variant=default]/tabs-list:data-active:text-primary-foreground dark:group-data-[variant=default]/tabs-list:data-active:border-primary dark:group-data-[variant=default]/tabs-list:data-active:bg-primary dark:group-data-[variant=default]/tabs-list:data-active:text-primary-foreground",
        // "raised" — muted track, active trigger lifts to bg-background
        // with a primary-tinted left edge + icon accent (ties into
        // --primary from /admin#theme, matching the section frame's
        // border-l-primary/40). No solid fill, unlike "default".
        "group-data-[variant=raised]/tabs-list:border-transparent group-data-[variant=raised]/tabs-list:text-muted-foreground group-data-[variant=raised]/tabs-list:hover:text-foreground group-data-[variant=raised]/tabs-list:data-active:border-primary/40 group-data-[variant=raised]/tabs-list:data-active:bg-background group-data-[variant=raised]/tabs-list:data-active:text-foreground group-data-[variant=raised]/tabs-list:data-active:shadow-sm dark:group-data-[variant=raised]/tabs-list:data-active:border-primary/40 dark:group-data-[variant=raised]/tabs-list:data-active:bg-background dark:group-data-[variant=raised]/tabs-list:data-active:text-foreground group-data-[variant=raised]/tabs-list:data-active:[&_svg]:text-primary",
        "after:absolute after:bg-primary after:opacity-0 after:transition-opacity group-data-horizontal/tabs:after:inset-x-0 group-data-horizontal/tabs:after:bottom-[-5px] group-data-horizontal/tabs:after:h-0.5 group-data-vertical/tabs:after:inset-y-0 group-data-vertical/tabs:after:-right-1 group-data-vertical/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-active:after:opacity-100",
        className
      )}
      {...props}
    />
  )
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("flex-1 text-sm outline-none", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }

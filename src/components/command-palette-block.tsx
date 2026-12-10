"use client"

import * as React from "react"
import {
  RiArrowRightLine,
  RiBookOpenLine,
  RiFileChartLine,
  RiFileLine,
  RiFolderLine,
  RiHashtag,
  RiSearchLine,
  RiUserSettingsLine,
  RiWindowLine,
} from "@remixicon/react"

import { Button } from "@/components/ui/button"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Kbd, KbdGroup } from "@/components/ui/kbd"

const COMMAND_GROUP_CLASS =
  "p-1.5 **:[[cmdk-group-heading]]:px-3 **:[[cmdk-group-heading]]:font-medium **:[[cmdk-group-heading]]:tracking-wide"
const COMMAND_ITEM_CLASS = "gap-2.5 px-3 py-2.5 text-sm"

const recentItems = [
  { icon: RiFileLine, label: "Q3 Budget Review.xlsx", time: "2 Min Ago" },
  { icon: RiWindowLine, label: "Acme Design System", time: "1 Hour Ago" },
  { icon: RiBookOpenLine, label: "Onboarding Docs", time: "Yesterday" },
]

const results = [
  { icon: RiFolderLine, label: "Marketing Assets", category: "Folder" },
  {
    icon: RiFileChartLine,
    label: "Campaign Performance Report",
    category: "File",
  },
  { icon: RiHashtag, label: "acme-design", category: "Channel" },
  { icon: RiUserSettingsLine, label: "Account Settings", category: "Settings" },
]

/**
 * Reference implementation of the 7ovr `command-palette-2` block.
 * Kept for layout reference; the live app palette lives in AppLayout and
 * uses the same structure (header input / scrollable list / footer hint bar).
 */
export default function CommandPaletteBlock() {
  const [open, setOpen] = React.useState(true)
  const [, setRanLabel] = React.useState<string | null>(null)

  function run(label: string) {
    setRanLabel(label)
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="w-[280px] justify-between">
          <span className="flex items-center gap-2">
            <RiSearchLine data-icon="inline-start" aria-hidden="true" />
            Type a command or search…
          </span>
          <KbdGroup>
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
          </KbdGroup>
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[85vh] gap-0 overflow-hidden p-0 sm:max-w-2xl"
        showCloseButton={false}
      >
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <DialogDescription className="sr-only">
          Search recent items and results.
        </DialogDescription>
        <Command className="flex-1 overflow-y-auto">
          <CommandInput placeholder="Search recent items and results…" />
          <CommandList>
            <CommandEmpty>No results found.</CommandEmpty>
            <CommandGroup heading="Recent" className={COMMAND_GROUP_CLASS}>
              {recentItems.map((item) => (
                <CommandItem
                  key={item.label}
                  value={item.label}
                  onSelect={() => run(item.label)}
                  className={COMMAND_ITEM_CLASS}
                >
                  <item.icon data-icon="inline-start" aria-hidden="true" />
                  {item.label}
                  <span className="ml-auto text-xs text-muted-foreground">
                    {item.time}
                  </span>
                  <RiArrowRightLine
                    data-icon="inline-end"
                    className="opacity-0 group-data-[selected=true]/command-item:opacity-100"
                    aria-hidden="true"
                  />
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading="Results" className={COMMAND_GROUP_CLASS}>
              {results.map((item) => (
                <CommandItem
                  key={item.label}
                  value={item.label}
                  onSelect={() => run(item.label)}
                  className={COMMAND_ITEM_CLASS}
                >
                  <item.icon data-icon="inline-start" aria-hidden="true" />
                  {item.label}
                  <span className="text-muted-foreground">{item.category}</span>
                  <CommandShortcut>
                    <Kbd>↵</Kbd>
                  </CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
          <div className="border-t border-border py-3">
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
              <div className="flex items-center gap-1.5">
                <KbdGroup>
                  <Kbd>↑</Kbd>
                  <Kbd>↓</Kbd>
                </KbdGroup>
                to navigate
              </div>
              <div className="flex items-center gap-1.5">
                <Kbd>↵</Kbd>
                to open
              </div>
              <div className="flex items-center gap-1.5">
                <Kbd>Esc</Kbd>
                to close
              </div>
            </div>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

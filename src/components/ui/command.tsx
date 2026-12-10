"use client"

import * as React from "react"
import { Command as CommandPrimitive } from "cmdk"

import { cn } from "@/lib/utils"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { SearchIcon, XIcon } from "lucide-react"

function Command({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      data-slot="command"
      className={cn(
        "flex size-full min-h-0 flex-col overflow-hidden bg-popover text-popover-foreground",
        className
      )}
      {...props}
    />
  )
}

function CommandDialog({
  title = "Command Palette",
  description = "Search for a command to run...",
  children,
  footer,
  className,
  showCloseButton = false,
  variant: _variant,
  ...props
}: Omit<React.ComponentProps<typeof Dialog>, "children"> & {
  title?: string
  description?: string
  className?: string
  showCloseButton?: boolean
  /**
   * Compat no-op. Legacy 7ovr/reui CommandDialog accepted a `variant`
   * prop (e.g. "clean") to toggle header visibility. The current
   * implementation always renders an sr-only header and ignores variant.
   */
  variant?: string
  /**
   * Footer slot under the list. Omit for the default kbd hint bar;
   * pass `null` to hide; pass a node for a custom footer.
   * (`??` would treat `null` as missing and re-show the default.)
   */
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <Dialog {...props}>
      <DialogHeader className="sr-only">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <DialogContent
        className={cn(
          // 7ovr search-5 / command-palette layout: bounded opaque panel.
          // Cap the shell to the viewport so two-column palettes (list + preview)
          // cannot grow past the screen; the list scrolls inside (min-h-0 flex-1).
          // bg-background keeps the right preview column from reading as hollow
          // against the page (search-5 uses solid bg-background + shadow-sm).
          "flex max-h-[min(85dvh,720px)] flex-col gap-0 overflow-hidden border border-border bg-background p-0 shadow-sm sm:max-w-2xl",
          // Room for the absolute top-right close control over the search row.
          showCloseButton && "**:data-[slot=command-input-wrapper]:pr-11",
          className
        )}
        showCloseButton={showCloseButton}
      >
        {/* cmdk requires a Command root store; without it Input/List crash on .subscribe.
            Flex column: input (sticky) + list (scroll) + footer (hint bar). */}
        <Command className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background text-foreground">
          {children}
          {footer === undefined ? (
            <div className="shrink-0 border-t border-border py-3">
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
          ) : (
            footer
          )}
        </Command>
      </DialogContent>
    </Dialog>
  )
}

function CommandInput({
  className,
  showClear = false,
  onClear,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Input> & {
  /** When true, show a trailing clear (X) control (7ovr search-5). */
  showClear?: boolean
  /** Called when the clear control is activated. */
  onClear?: () => void
}) {
  return (
    <div
      data-slot="command-input-wrapper"
      className="flex shrink-0 items-center border-b border-border px-3"
    >
      <SearchIcon className="size-4 shrink-0 opacity-50" />
      <CommandPrimitive.Input
        data-slot="command-input"
        className={cn(
          "h-12 w-full bg-transparent pl-3 text-sm outline-hidden placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        {...props}
      />
      {showClear ? (
        <button
          type="button"
          data-slot="command-input-clear"
          aria-label="Clear search"
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            onClear?.()
          }}
          className="ml-1 inline-flex size-7 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
        >
          <XIcon className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}

function CommandList({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.List>) {
  return (
    <CommandPrimitive.List
      data-slot="command-list"
      className={cn(
        "min-h-0 max-h-[min(60vh,520px)] flex-1 scroll-py-2 overflow-y-auto overflow-x-hidden outline-none",
        className
      )}
      {...props}
    />
  )
}

function CommandEmpty({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Empty>) {
  return (
    <CommandPrimitive.Empty
      data-slot="command-empty"
      className={cn("py-6 text-center text-sm", className)}
      {...props}
    />
  )
}

function CommandGroup({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      data-slot="command-group"
      className={cn(
        "overflow-hidden p-1 text-foreground **:[[cmdk-group-heading]]:px-2 **:[[cmdk-group-heading]]:py-1.5 **:[[cmdk-group-heading]]:text-xs **:[[cmdk-group-heading]]:font-medium **:[[cmdk-group-heading]]:text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

function CommandSeparator({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Separator>) {
  return (
    <CommandPrimitive.Separator
      data-slot="command-separator"
      className={cn("-mx-1 h-px bg-border", className)}
      {...props}
    />
  )
}

function CommandItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      className={cn(
        "group/command-item relative flex cursor-default items-center gap-2.5 rounded-md px-3 py-2.5 text-sm outline-hidden select-none in-data-[slot=dialog-content]:rounded-md! data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 data-selected:bg-primary/10 data-selected:text-primary dark:data-selected:bg-primary/15 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 data-selected:*:[svg]:text-primary",
        className
      )}
      {...props}
    >
      {children}
    </CommandPrimitive.Item>
  )
}

function CommandShortcut({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="command-shortcut"
      className={cn(
        "ml-auto text-xs tracking-widest text-muted-foreground group-data-selected/command-item:text-primary",
        className
      )}
      {...props}
    />
  )
}

export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
  CommandSeparator,
}

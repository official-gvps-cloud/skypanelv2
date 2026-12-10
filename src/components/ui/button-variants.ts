import { cva, type VariantProps } from "class-variance-authority"

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium font-mono ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:fill-currentColor [&_svg]:stroke-currentColor",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline:
          "border border-primary bg-primary/10 text-primary hover:bg-primary/20",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "text-primary hover:bg-primary/10",
        link: "text-primary underline-offset-4 hover:underline",
        terminal:
          "border border-border bg-card text-foreground hover:bg-muted/50 before:content-['$'] before:text-primary before:mr-0.5 before:font-mono",
        glitch:
          "border border-primary/40 bg-primary/10 text-primary hover:bg-primary/20",
        "ghost-mono":
          "text-foreground hover:bg-muted/60 rounded-md",
        // SiteTopBar CTA — square corners, sans body type (mono stays for code/SSH).
        topbar:
          "bg-primary text-primary-foreground hover:bg-primary/90 font-sans rounded-md",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-md px-3",
        lg: "h-11 rounded-md px-8",
        icon: "h-10 w-10",
        "icon-sm": "h-7 w-7 rounded-md",
        // Compact primary CTA for SiteTopBar. h-8 lines up with the 14-tall
        // (h-14) header row.
        "sm-topbar": "h-8 rounded-md px-3 font-sans",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export type ButtonVariantProps = VariantProps<typeof buttonVariants>

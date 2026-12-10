import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/contexts/ThemeContext";

interface LogoProps {
  /**
   * Size of the logo icon
   * @default 'md'
   */
  size?: "sm" | "md" | "lg" | "xl";
  /** Additional CSS classes */
  className?: string;
}

const sizeMap = {
  sm: 16,
  md: 20,
  lg: 32,
  xl: 48,
} as const;

/**
 * Logo component used across the site. Renders the uploaded logo from the
 * admin theme settings when one exists; otherwise falls back to the default
 * favicon.svg mask (also used if the uploaded image fails to load).
 */
export function Logo({ size = "md", className }: LogoProps) {
  const dimension = sizeMap[size];
  const { branding } = useTheme();
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    setLogoFailed(false);
  }, [branding.logoUrl]);

  const uploadedSrc = !logoFailed && branding.logoUrl ? branding.logoUrl : null;

  if (uploadedSrc) {
    return (
      <img
        src={uploadedSrc}
        alt=""
        width={dimension}
        height={dimension}
        onError={() => setLogoFailed(true)}
        className={cn("inline-block shrink-0 object-contain", className)}
      />
    );
  }

  return (
    <span
      role="img"
      aria-label="Logo"
      className={cn("inline-block shrink-0 bg-current text-foreground", className)}
      style={{
        width: dimension,
        height: dimension,
        WebkitMaskImage: 'url("/favicon.svg")',
        maskImage: 'url("/favicon.svg")',
        WebkitMaskPosition: "center",
        maskPosition: "center",
        WebkitMaskRepeat: "no-repeat",
        maskRepeat: "no-repeat",
        WebkitMaskSize: "contain",
        maskSize: "contain",
      }}
    />
  );
}

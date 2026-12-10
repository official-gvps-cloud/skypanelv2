import type { ComponentType } from "react";
import {
  BookOpen,
  Rocket,
  User,
  CreditCard,
  Server,
  Code,
  Globe,
  HardDrive,
  Container,
  Boxes,
  type LucideIcon,
} from "lucide-react";

/**
 * Map a category icon string (stored in the database) to a Lucide icon component.
 * Unknown values fall back to BookOpen, which matches the previous behaviour.
 */
export const categoryIconMap: Record<string, LucideIcon> = {
  Rocket,
  User,
  CreditCard,
  Server,
  Code,
  Globe,
  HardDrive,
  Container,
  Boxes,
};

export function getCategoryIcon(iconName: string | null | undefined): ComponentType<{
  className?: string;
}> {
  return categoryIconMap[iconName || ""] || BookOpen;
}

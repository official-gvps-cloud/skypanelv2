/**
 * Shared frontend utility functions.
 *
 * @module src/lib/utils
 */

import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

/**
 * Merges Tailwind CSS class names, resolving conflicts (last one wins).
 *
 * Combines `clsx` (conditional class composition) with `tailwind-merge`
 * (dedupes conflicting Tailwind utility classes, e.g. `p-2 p-4` -> `p-4`).
 * Use this instead of template-string class concatenation for any
 * component that accepts a `className` prop or composes conditional classes.
 *
 * @param inputs - Class values (strings, objects, arrays, falsy values)
 * @returns Merged class name string
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Formats an ISO timestamp as a human-readable relative time string
 * (e.g. "5 minutes ago", "2 days ago").
 *
 * @param value - ISO timestamp string, or null/undefined
 * @returns Relative time string, or "" if value is missing/invalid
 */
export function formatRelativeTime(value: string | null | undefined): string {
  if (!value) return ""
  const timestamp = new Date(value).getTime()
  if (!Number.isFinite(timestamp)) return ""
  const diffMs = Date.now() - timestamp
  const minutes = Math.floor(diffMs / 60000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`
  const weeks = Math.floor(days / 7)
  if (weeks < 4) return `${weeks} week${weeks === 1 ? "" : "s"} ago`
  const months = Math.floor(days / 30)
  return `${months} month${months === 1 ? "" : "s"} ago`
}

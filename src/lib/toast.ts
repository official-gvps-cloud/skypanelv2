/**
 * App toast facade over Sonner — ReUI/shadcn pattern catalog.
 *
 * All product code should import from here (`import { toast } from "@/lib/toast"`),
 * never from `"sonner"` directly. This encodes the 21 ReUI sonner compositions so
 * call sites cannot re-introduce solid-fill `richColors` pills or invent styling.
 *
 * `toast` is callable (basic message, pattern 1) AND exposes named methods for
 * every other pattern. Drop-in for `sonner`'s `toast`.
 *
 * Visual contract lives in:
 * - src/components/ui/sonner.tsx  (Toaster mount, icons, --normal-* tokens)
 * - src/index.css                 ([data-sonner-toast][data-type=...] accent borders)
 *
 * Pattern catalog (see plan):
 *  1  basic            → toast(msg) / toast.message
 *  2  success          → toast.success
 *  3  error            → toast.error
 *  4  warning          → toast.warning
 *  5  info             → toast.info
 *  6  with description → toast.*Described / { description }
 *  7  colored icons    → Toaster icons (automatic)
 *  8  duration short   → toast.short
 *  9  duration default → toast.success / .info / .warning (DEFAULT)
 * 10  duration long    → toast.error (LONG) / toast.critical
 * 11  action button    → toast.successAction / toast.errorAction
 * 12  cancel button    → toast.errorChoice
 * 13  loading          → toast.loading
 * 14  promise          → toast.promise
 * 15  status / alert   → typed 2–5 (enforced)
 * 16  accent border    → CSS data-type (automatic)
 * 17  position default → Toaster bottom-right
 * 18  position mobile  → CSS top-center ≤767px
 * 19  close button     → Toaster closeButton
 * 20  expand/multiline → description long body
 * 21  custom / integration → toast.custom
 */

import * as React from "react"
import { toast as sonner, type ExternalToast } from "sonner"

export type ToastOptions = ExternalToast

type Description = React.ReactNode
type ActionOpts = {
  label: React.ReactNode
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void
}

/** Duration presets (ms). */
export const TOAST_DURATION = {
  short: 2500,
  default: 4000,
  long: 8000,
  critical: 10000,
} as const

type Title = (() => React.ReactNode) | React.ReactNode
type PromiseInput<T> = Promise<T> | (() => Promise<T>)
type PromiseResult<T> =
  | string
  | React.ReactNode
  | ((data: T) => React.ReactNode | string | Promise<React.ReactNode | string>)

function merge(
  defaults: ToastOptions,
  opts?: ToastOptions,
): ToastOptions {
  return { ...defaults, ...opts }
}

type ToastFn = {
  /** 1. Basic toast — neutral ack. */
  (msg: Title, opts?: ToastOptions): string | number
  message(msg: Title, opts?: ToastOptions): string | number

  // ── 2–5. Status ───────────────────────────────────────────────────────
  success(msg: Title, opts?: ToastOptions): string | number
  error(msg: Title, opts?: ToastOptions): string | number
  warning(msg: Title, opts?: ToastOptions): string | number
  info(msg: Title, opts?: ToastOptions): string | number

  // ── 6 + 20. With description / expand ─────────────────────────────────
  successDescribed(
    msg: Title,
    description: Description,
    opts?: ToastOptions,
  ): string | number
  errorDescribed(
    msg: Title,
    description: Description,
    opts?: ToastOptions,
  ): string | number
  warningDescribed(
    msg: Title,
    description: Description,
    opts?: ToastOptions,
  ): string | number
  infoDescribed(
    msg: Title,
    description: Description,
    opts?: ToastOptions,
  ): string | number

  // ── 8–10. Duration-aware shortcuts ─────────────────────────────────────
  short(msg: Title, opts?: ToastOptions): string | number
  critical(msg: Title, opts?: ToastOptions): string | number

  // ── 11–12. Action / cancel ────────────────────────────────────────────
  successAction(
    msg: Title,
    action: ActionOpts,
    opts?: ToastOptions,
  ): string | number
  errorAction(
    msg: Title,
    action: ActionOpts,
    opts?: ToastOptions,
  ): string | number
  errorChoice(
    msg: Title,
    action: ActionOpts,
    cancel: ActionOpts,
    opts?: ToastOptions,
  ): string | number

  // ── 13. Loading ───────────────────────────────────────────────────────
  loading(msg: Title, opts?: ToastOptions): string | number

  // ── 14. Promise ──────────────────────────────────────────────────────
  promise: <T>(
    promise: PromiseInput<T>,
    labels: {
      loading: React.ReactNode
      success: PromiseResult<T>
      error: PromiseResult<unknown>
      description?: PromiseResult<T>
      finally?: () => void | Promise<void>
    },
    opts?: ToastOptions,
  ) => string | number

  // ── 21. Custom / integration JSX ──────────────────────────────────────
  custom(
    jsx: (id: number | string) => React.ReactElement,
    opts?: ToastOptions,
  ): string | number

  // ── Misc ──────────────────────────────────────────────────────────────
  dismiss(id?: number | string): string | number
}

const base = {
  // 1. Basic (callable form assigned below)
  message(msg: Title, opts?: ToastOptions) {
    return sonner(msg, merge({ duration: TOAST_DURATION.default }, opts))
  },

  // 2–5. Status
  success(msg: Title, opts?: ToastOptions) {
    return sonner.success(msg, merge({ duration: TOAST_DURATION.default }, opts))
  },
  error(msg: Title, opts?: ToastOptions) {
    return sonner.error(msg, merge({ duration: TOAST_DURATION.long }, opts))
  },
  warning(msg: Title, opts?: ToastOptions) {
    return sonner.warning(msg, merge({ duration: TOAST_DURATION.default }, opts))
  },
  info(msg: Title, opts?: ToastOptions) {
    return sonner.info(msg, merge({ duration: TOAST_DURATION.default }, opts))
  },

  // 6 + 20. With description
  successDescribed(msg: Title, description: Description, opts?: ToastOptions) {
    return sonner.success(
      msg,
      merge({ description, duration: TOAST_DURATION.default }, opts),
    )
  },
  errorDescribed(msg: Title, description: Description, opts?: ToastOptions) {
    return sonner.error(
      msg,
      merge({ description, duration: TOAST_DURATION.long }, opts),
    )
  },
  warningDescribed(msg: Title, description: Description, opts?: ToastOptions) {
    return sonner.warning(
      msg,
      merge({ description, duration: TOAST_DURATION.default }, opts),
    )
  },
  infoDescribed(msg: Title, description: Description, opts?: ToastOptions) {
    return sonner.info(
      msg,
      merge({ description, duration: TOAST_DURATION.default }, opts),
    )
  },

  // 8–10. Duration-aware shortcuts
  short(msg: Title, opts?: ToastOptions) {
    return sonner.success(msg, merge({ duration: TOAST_DURATION.short }, opts))
  },
  critical(msg: Title, opts?: ToastOptions) {
    return sonner.error(msg, merge({ duration: TOAST_DURATION.critical }, opts))
  },

  // 11–12. Action / cancel
  successAction(msg: Title, action: ActionOpts, opts?: ToastOptions) {
    return sonner.success(
      msg,
      merge({ action, duration: TOAST_DURATION.default }, opts),
    )
  },
  errorAction(msg: Title, action: ActionOpts, opts?: ToastOptions) {
    return sonner.error(
      msg,
      merge({ action, duration: TOAST_DURATION.long }, opts),
    )
  },
  errorChoice(
    msg: Title,
    action: ActionOpts,
    cancel: ActionOpts,
    opts?: ToastOptions,
  ) {
    return sonner.error(
      msg,
      merge(
        { action, cancel, duration: TOAST_DURATION.critical },
        opts,
      ),
    )
  },

  // 13. Loading
  loading(msg: Title, opts?: ToastOptions) {
    return sonner.loading(msg, opts)
  },

  // 14. Promise
  promise<T>(
    promise: PromiseInput<T>,
    labels: {
      loading: React.ReactNode
      success: PromiseResult<T>
      error: PromiseResult<unknown>
      description?: PromiseResult<T>
      finally?: () => void | Promise<void>
    },
    opts?: ToastOptions,
  ) {
    return sonner.promise(promise, { ...labels, ...opts })
  },

  // 21. Custom / integration JSX
  custom(
    jsx: (id: number | string) => React.ReactElement,
    opts?: ToastOptions,
  ) {
    return sonner.custom(jsx, opts)
  },

  // Misc
  dismiss(id?: number | string) {
    return sonner.dismiss(id)
  },
}

// Make `toast` itself callable (pattern 1) with methods attached.
function _toast(msg: Title, opts?: ToastOptions) {
  return sonner(msg, merge({ duration: TOAST_DURATION.default }, opts))
}

export const toast = Object.assign(_toast, base) as ToastFn

export type { ExternalToast }

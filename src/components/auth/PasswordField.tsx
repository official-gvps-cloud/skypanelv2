import React, { useMemo, useState } from "react";
import { Eye, EyeOff, Check, X } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";

interface PasswordFieldProps
  extends Omit<React.ComponentProps<typeof InputGroupInput>, "type"> {
  /** Render the live strength meter + requirement hints below the input. */
  showStrength?: boolean;
}

const REQUIREMENTS = [
  { label: "At least 8 characters", test: (v: string) => v.length >= 8 },
  { label: "One uppercase letter", test: (v: string) => /[A-Z]/.test(v) },
  { label: "One number", test: (v: string) => /\d/.test(v) },
  {
    label: "One symbol",
    test: (v: string) => /[^A-Za-z0-9]/.test(v),
  },
];

const STRENGTH_LABELS = ["Too weak", "Weak", "Fair", "Good", "Strong"];

/**
 * Password input with a visibility toggle, optionally with a strength
 * meter (Register / Reset flows). Built on the shared InputGroup so the
 * toggle sits inside the field border instead of being absolutely
 * positioned over it.
 */
export function PasswordField({
  showStrength = false,
  className,
  value,
  ...props
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const password = typeof value === "string" ? value : "";

  const passed = useMemo(
    () => REQUIREMENTS.filter((req) => req.test(password)).length,
    [password]
  );

  return (
    <div className="flex w-full flex-col gap-2">
      <InputGroup className={cn("bg-background/60", className)}>
        <InputGroupInput
          type={visible ? "text" : "password"}
          value={value}
          {...props}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-xs"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? "Hide password" : "Show password"}
            aria-pressed={visible}
          >
            {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>

      {showStrength ? (
        <div className="flex flex-col gap-2" aria-live="polite">
          <div className="flex gap-1" role="presentation">
            {REQUIREMENTS.map((req, index) => (
              <span
                key={req.label}
                className={cn(
                  "h-1 flex-1 rounded-full transition-colors duration-300",
                  index < passed
                    ? passed <= 1
                      ? "bg-destructive"
                      : passed <= 2
                        ? "bg-amber-500"
                        : passed <= 3
                          ? "bg-yellow-500"
                          : "bg-emerald-500"
                    : "bg-border"
                )}
              />
            ))}
          </div>
          {password ? (
            <>
              <p className="text-xs text-muted-foreground">
                Password strength:{" "}
                <span
                  className={cn(
                    "font-medium",
                    passed <= 1
                      ? "text-destructive"
                      : passed <= 2
                        ? "text-amber-500"
                        : passed <= 3
                          ? "text-yellow-600"
                          : "text-emerald-500"
                  )}
                >
                  {STRENGTH_LABELS[passed]}
                </span>
              </p>
              <ul className="flex flex-col gap-1">
                {REQUIREMENTS.map((req) => {
                  const met = req.test(password);
                  return (
                    <li
                      key={req.label}
                      className={cn(
                        "flex items-center gap-1.5 text-xs",
                        met ? "text-emerald-500" : "text-muted-foreground"
                      )}
                    >
                      {met ? (
                        <Check className="size-3 shrink-0" />
                      ) : (
                        <X className="size-3 shrink-0" />
                      )}
                      {req.label}
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

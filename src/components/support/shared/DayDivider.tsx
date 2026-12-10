import React from "react";

/**
 * Full-width date separator rendered between ticket messages that fall on
 * different calendar days. Matches the look of the "Original Request" divider
 * in AdminSupportView (centered label over a hairline border).
 *
 * The {@link dayKey} / {@link dayLabel} helpers live in `./constants` so this
 * file stays a pure component export (keeps react-refresh happy).
 */
export const DayDivider: React.FC<{ label: string }> = ({ label }) => (
  <div className="relative" role="separator" aria-orientation="horizontal" aria-label={label}>
    <div className="absolute inset-0 flex items-center" aria-hidden="true">
      <div className="w-full border-t border-border" />
    </div>
    <div className="relative flex justify-center">
      <span className="bg-background px-2 text-xs text-muted-foreground uppercase tracking-wider font-medium">
        {label}
      </span>
    </div>
  </div>
);

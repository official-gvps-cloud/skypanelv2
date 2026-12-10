import { describe, expect, it } from "vitest";

import {
  cycleIsOverdue,
  daysUntil,
  formatCompactHoursRemaining,
  formatDaysRemaining,
  formatHoursRemaining,
  hoursUntilEmpty,
  LOW_WALLET_USD,
  remainingToneFromDays,
  remainingToneFromHours,
  soonestIso,
  walletRunway,
} from "@/lib/serviceRunway";

const HOUR = 3_600_000;
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 8, 18, 12, 0, 0);

describe("daysUntil", () => {
  it("returns null for missing or invalid dates", () => {
    expect(daysUntil(null, NOW)).toBeNull();
    expect(daysUntil("", NOW)).toBeNull();
    expect(daysUntil("not-a-date", NOW)).toBeNull();
  });

  it("counts whole days remaining and goes negative when overdue", () => {
    expect(daysUntil(new Date(NOW + 3 * DAY).toISOString(), NOW)).toBe(3);
    expect(daysUntil(new Date(NOW).toISOString(), NOW)).toBe(0);
    expect(daysUntil(new Date(NOW - 2 * DAY).toISOString(), NOW)).toBe(-2);
  });
});

describe("hoursUntilEmpty", () => {
  it("returns null when there is no hourly burn", () => {
    expect(hoursUntilEmpty(20, 0)).toBeNull();
    expect(hoursUntilEmpty(20, -1)).toBeNull();
  });

  it("returns 0 when the wallet is empty against a burn rate", () => {
    expect(hoursUntilEmpty(0, 0.05)).toBe(0);
    expect(hoursUntilEmpty(-1, 0.05)).toBe(0);
  });

  it("divides balance by hourly burn", () => {
    expect(hoursUntilEmpty(10, 0.5)).toBe(20);
  });
});

describe("formatters and tones", () => {
  it("formats remaining days without inventing a cycle", () => {
    expect(formatDaysRemaining(null)).toBeNull();
    expect(formatDaysRemaining(4)).toBe("4 days left");
    expect(formatDaysRemaining(1)).toBe("1 day left");
    expect(formatDaysRemaining(0)).toBe("Due today");
    expect(formatDaysRemaining(-1)).toBe("Overdue by 1 day");
    expect(formatDaysRemaining(-4)).toBe("Overdue by 4 days");
  });

  it("formats estimated runtime from hours-until-empty", () => {
    expect(formatHoursRemaining(null)).toBeNull();
    expect(formatHoursRemaining(0)).toBe("Wallet empty");
    expect(formatHoursRemaining(0.4)).toBe("< 1 hour of runtime");
    expect(formatHoursRemaining(5)).toBe("~5 hours of runtime");
    expect(formatHoursRemaining(30)).toBe("~1 day of runtime");
    expect(formatHoursRemaining(50)).toBe("~2 days of runtime");
  });

  it("formats compact runtime for KPI tiles", () => {
    expect(formatCompactHoursRemaining(null)).toBeNull();
    expect(formatCompactHoursRemaining(0)).toBe("Empty");
    expect(formatCompactHoursRemaining(0.4)).toBe("<1h");
    expect(formatCompactHoursRemaining(14)).toBe("~14h");
    expect(formatCompactHoursRemaining(30)).toBe("~1d");
  });

  it("escalates tone near expiry", () => {
    expect(remainingToneFromDays(10)).toBe("ok");
    expect(remainingToneFromDays(3)).toBe("warning");
    expect(remainingToneFromDays(0)).toBe("critical");
    expect(remainingToneFromHours(80)).toBe("ok");
    expect(remainingToneFromHours(48)).toBe("warning");
    expect(remainingToneFromHours(12)).toBe("critical");
  });
});

describe("walletRunway", () => {
  it("does not invent remaining-days when nothing is burning hourly", () => {
    expect(walletRunway(20, 0).text).toBe("Wallet billed hourly");
    expect(walletRunway(20, 0).compact).toBe("Hourly");
    expect(walletRunway(2, 0).tone).toBe("warning");
  });

  it("maps hours-until-empty when VPS are on the meter", () => {
    const runway = walletRunway(LOW_WALLET_USD, 0.5);
    expect(runway.hours).toBe(10);
    expect(runway.text).toBe("~10 hours of runtime");
    expect(runway.tone).toBe("critical");
  });
});

describe("cycleIsOverdue / soonestIso", () => {
  it("treats due-today and past dates as overdue", () => {
    expect(cycleIsOverdue(new Date(NOW).toISOString(), NOW)).toBe(true);
    expect(cycleIsOverdue(new Date(NOW + DAY).toISOString(), NOW)).toBe(false);
    expect(cycleIsOverdue(null, NOW)).toBe(false);
  });

  it("picks the soonest valid timestamp", () => {
    const a = new Date(NOW + 2 * DAY).toISOString();
    const b = new Date(NOW + HOUR).toISOString();
    expect(soonestIso([null, "nope", a, b])).toBe(b);
    expect(soonestIso([null, ""])).toBeNull();
  });
});

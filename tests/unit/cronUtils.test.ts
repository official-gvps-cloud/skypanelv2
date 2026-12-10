import { describe, expect, it } from "vitest";

import {
  applyFrequency,
  DEFAULT_SCHEDULE,
  describeCronSchedule,
  describeCronScheduleSentence,
  frequencyFromSchedule,
  fromCronSchedule,
  toCronSchedule,
  WILDCARD_SCHEDULE,
} from "../../src/pages/hosting-detail/cronUtils";

describe("DEFAULT_SCHEDULE", () => {
  it("defaults new jobs to daily midnight, not every minute", () => {
    expect(DEFAULT_SCHEDULE).toEqual({
      minute: "0",
      hour: "0",
      dayOfMonth: "*",
      month: "*",
      dayOfWeek: "*",
    });
    expect(fromCronSchedule(DEFAULT_SCHEDULE)).toEqual({
      kind: "daily",
      minute: 0,
      hour: 0,
    });
  });
});

describe("toCronSchedule / fromCronSchedule", () => {
  it("round-trips every minute", () => {
    const schedule = toCronSchedule({ kind: "every_minute" });
    expect(schedule).toEqual(WILDCARD_SCHEDULE);
    expect(fromCronSchedule(schedule)).toEqual({ kind: "every_minute" });
  });

  it("round-trips interval minutes", () => {
    const schedule = toCronSchedule({ kind: "every_n_minutes", intervalMinutes: 15 });
    expect(schedule).toEqual({ ...WILDCARD_SCHEDULE, minute: "*/15" });
    expect(fromCronSchedule(schedule)).toEqual({
      kind: "every_n_minutes",
      intervalMinutes: 15,
    });
  });

  it("round-trips hourly", () => {
    const schedule = toCronSchedule({ kind: "hourly", minute: 15 });
    expect(schedule).toEqual({ ...WILDCARD_SCHEDULE, minute: "15" });
    expect(fromCronSchedule(schedule)).toEqual({ kind: "hourly", minute: 15 });
  });

  it("round-trips daily", () => {
    const schedule = toCronSchedule({ kind: "daily", hour: 14, minute: 30 });
    expect(schedule).toEqual({ ...WILDCARD_SCHEDULE, minute: "30", hour: "14" });
    expect(fromCronSchedule(schedule)).toEqual({
      kind: "daily",
      hour: 14,
      minute: 30,
    });
  });

  it("round-trips weekly", () => {
    const schedule = toCronSchedule({
      kind: "weekly",
      hour: 9,
      minute: 0,
      dayOfWeek: 1,
    });
    expect(schedule).toEqual({
      ...WILDCARD_SCHEDULE,
      minute: "0",
      hour: "9",
      dayOfWeek: "1",
    });
    expect(fromCronSchedule(schedule)).toEqual({
      kind: "weekly",
      hour: 9,
      minute: 0,
      dayOfWeek: 1,
    });
  });

  it("treats Sunday as 7 as weekly Sunday", () => {
    expect(
      fromCronSchedule({
        ...WILDCARD_SCHEDULE,
        minute: "0",
        hour: "0",
        dayOfWeek: "7",
      }),
    ).toEqual({
      kind: "weekly",
      hour: 0,
      minute: 0,
      dayOfWeek: 0,
    });
  });

  it("round-trips monthly", () => {
    const schedule = toCronSchedule({
      kind: "monthly",
      hour: 2,
      minute: 0,
      dayOfMonth: 15,
    });
    expect(schedule).toEqual({
      ...WILDCARD_SCHEDULE,
      minute: "0",
      hour: "2",
      dayOfMonth: "15",
    });
    expect(fromCronSchedule(schedule)).toEqual({
      kind: "monthly",
      hour: 2,
      minute: 0,
      dayOfMonth: 15,
    });
  });

  it("classifies lists, ranges, both day fields, and a set month as custom", () => {
    expect(fromCronSchedule({ ...WILDCARD_SCHEDULE, minute: "0,30" })).toEqual({
      kind: "custom",
    });
    expect(fromCronSchedule({ ...WILDCARD_SCHEDULE, minute: "0-30" })).toEqual({
      kind: "custom",
    });
    expect(
      fromCronSchedule({
        ...WILDCARD_SCHEDULE,
        minute: "0",
        hour: "0",
        dayOfMonth: "1",
        dayOfWeek: "1",
      }),
    ).toEqual({ kind: "custom" });
    expect(
      fromCronSchedule({
        ...WILDCARD_SCHEDULE,
        minute: "0",
        hour: "0",
        dayOfMonth: "1",
        month: "1",
      }),
    ).toEqual({ kind: "custom" });
  });
});

describe("describeCronSchedule", () => {
  it("describes daily, weekly, monthly, and interval schedules in plain English", () => {
    expect(describeCronSchedule(toCronSchedule({ kind: "daily", hour: 2, minute: 0 }))).toBe(
      "Every day at 2:00 AM",
    );
    expect(describeCronSchedule(DEFAULT_SCHEDULE)).toBe("Every day at midnight");
    expect(
      describeCronSchedule(
        toCronSchedule({ kind: "weekly", hour: 9, minute: 0, dayOfWeek: 1 }),
      ),
    ).toBe("Every Monday at 9:00 AM");
    expect(
      describeCronSchedule(
        toCronSchedule({ kind: "monthly", hour: 0, minute: 0, dayOfMonth: 1 }),
      ),
    ).toBe("Every month on the 1st at midnight");
    expect(
      describeCronSchedule(toCronSchedule({ kind: "every_n_minutes", intervalMinutes: 15 })),
    ).toBe("Every 15 minutes");
    expect(describeCronSchedule(toCronSchedule({ kind: "hourly", minute: 0 }))).toBe("Every hour");
    expect(describeCronSchedule(toCronSchedule({ kind: "hourly", minute: 15 }))).toBe(
      "Every hour at :15",
    );
    expect(describeCronSchedule({ ...WILDCARD_SCHEDULE, minute: "0,30" })).toBe("Custom schedule");
  });

  it("builds a sentence preview for simple and custom schedules", () => {
    expect(describeCronScheduleSentence(DEFAULT_SCHEDULE)).toBe(
      "This will run every day at midnight.",
    );
    expect(describeCronScheduleSentence({ ...WILDCARD_SCHEDULE, minute: "0,30" })).toBe(
      "This will run on a custom schedule.",
    );
  });
});

describe("frequencyFromSchedule / applyFrequency", () => {
  it("maps interval minutes onto the frequency select values", () => {
    expect(frequencyFromSchedule(toCronSchedule({ kind: "every_n_minutes", intervalMinutes: 5 }))).toBe(
      "every_5",
    );
    expect(
      frequencyFromSchedule(toCronSchedule({ kind: "every_n_minutes", intervalMinutes: 7 })),
    ).toBe("custom");
  });

  it("preserves clock time when switching from daily to weekly", () => {
    const daily = toCronSchedule({ kind: "daily", hour: 14, minute: 30 });
    expect(applyFrequency("weekly", daily)).toEqual({
      ...WILDCARD_SCHEDULE,
      minute: "30",
      hour: "14",
      dayOfWeek: "0",
    });
  });
});

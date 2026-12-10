// Pure crontab helpers for the Enhance hosting cron page.
// The Enhance API stores each cron line as a single raw `expr` string
// (see repo-docs/enhance-oas3-api.yaml, CrontabFullListing) — these helpers
// convert between that string and the 5-field builder / plain-language model.

export interface CronSchedule {
  minute: string;
  hour: string;
  dayOfMonth: string;
  month: string;
  dayOfWeek: string;
}

export type CronFieldName = keyof CronSchedule;

export interface CronFieldBounds {
  label: string;
  min: number;
  max: number;
}

export interface ParsedCronExpr {
  schedule: CronSchedule;
  command: string;
}

export type SimpleKind =
  | "every_minute"
  | "every_n_minutes"
  | "hourly"
  | "daily"
  | "weekly"
  | "monthly"
  | "custom";

export interface SimpleSchedule {
  kind: SimpleKind;
  intervalMinutes?: number;
  minute?: number;
  hour?: number;
  dayOfWeek?: number;
  dayOfMonth?: number;
}

export const FREQUENCY_OPTIONS = [
  { value: "every_minute", label: "Every minute" },
  { value: "every_5", label: "Every 5 minutes" },
  { value: "every_10", label: "Every 10 minutes" },
  { value: "every_15", label: "Every 15 minutes" },
  { value: "every_30", label: "Every 30 minutes" },
  { value: "hourly", label: "Every hour" },
  { value: "daily", label: "Every day" },
  { value: "weekly", label: "Every week" },
  { value: "monthly", label: "Every month" },
  { value: "custom", label: "Custom" },
] as const;

export type FrequencyValue = (typeof FREQUENCY_OPTIONS)[number]["value"];

export const WEEKDAY_OPTIONS = [
  { value: 0, label: "Sunday" },
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
] as const;

export const SIMPLE_INTERVALS = [5, 10, 15, 30] as const;

export const WILDCARD_SCHEDULE: CronSchedule = {
  minute: "*",
  hour: "*",
  dayOfMonth: "*",
  month: "*",
  dayOfWeek: "*",
};

/** New jobs default to daily midnight — not every minute. */
export const DEFAULT_SCHEDULE: CronSchedule = {
  minute: "0",
  hour: "0",
  dayOfMonth: "*",
  month: "*",
  dayOfWeek: "*",
};

export const FIELD_ORDER: CronFieldName[] = ["minute", "hour", "dayOfMonth", "month", "dayOfWeek"];

export const FIELD_CONFIG: Record<CronFieldName, CronFieldBounds> = {
  minute: { label: "Minute", min: 0, max: 59 },
  hour: { label: "Hour", min: 0, max: 23 },
  dayOfMonth: { label: "Day of month", min: 1, max: 31 },
  month: { label: "Month", min: 1, max: 12 },
  dayOfWeek: { label: "Day of week", min: 0, max: 7 },
};

export const QUICK_PRESETS: { label: string; schedule: CronSchedule }[] = [
  { label: "Every minute", schedule: { ...WILDCARD_SCHEDULE } },
  {
    label: "Every 5 minutes",
    schedule: { ...WILDCARD_SCHEDULE, minute: "*/5" },
  },
  {
    label: "Every hour",
    schedule: { ...WILDCARD_SCHEDULE, minute: "0" },
  },
  {
    label: "Every day at midnight",
    schedule: { ...DEFAULT_SCHEDULE },
  },
  {
    label: "Every week (Sun midnight)",
    schedule: { ...DEFAULT_SCHEDULE, dayOfWeek: "0" },
  },
  {
    label: "Every month (1st midnight)",
    schedule: { ...DEFAULT_SCHEDULE, dayOfMonth: "1" },
  },
];

// Five required schedule fields plus an optional sixth command token (greedy, allows spaces).
// Kept separate from semantic validation so parse/compose stay a perfect inverse.
const STANDARD_CRON_PATTERN = /^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)(?:\s+(.+))?$/;
const ENV_VAR_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function isValidEnvironmentVariableKey(value: string) {
  return ENV_VAR_PATTERN.test(value.trim());
}

export function parseCronExpr(expr: string): ParsedCronExpr | null {
  const trimmed = expr.trim();
  if (!trimmed || trimmed.startsWith("@")) {
    return null;
  }

  const match = trimmed.match(STANDARD_CRON_PATTERN);
  if (!match) {
    return null;
  }

  const [, minute, hour, dayOfMonth, month, dayOfWeek, command = ""] = match;
  return {
    schedule: { minute, hour, dayOfMonth, month, dayOfWeek },
    command: command.trim(),
  };
}

export function composeCronExpr(schedule: CronSchedule, command: string) {
  const head = [
    schedule.minute.trim(),
    schedule.hour.trim(),
    schedule.dayOfMonth.trim(),
    schedule.month.trim(),
    schedule.dayOfWeek.trim(),
  ].join(" ");
  const cmd = command.trim();
  return cmd ? `${head} ${cmd}` : head;
}

export function normalizeCronLine(value: string) {
  return value.trim().replace(/[ \t]+/g, " ");
}

function validateSegment(segment: string, bounds: CronFieldBounds): string | null {
  if (segment === "*") {
    return null;
  }

  if (/^\*\/\d+$/.test(segment)) {
    const step = Number(segment.slice(2));
    if (step < 1) {
      return `${bounds.label} step must be at least 1.`;
    }
    return null;
  }

  if (/^\d+$/.test(segment)) {
    const value = Number(segment);
    if (value < bounds.min || value > bounds.max) {
      return `${bounds.label} must be between ${bounds.min} and ${bounds.max}.`;
    }
    return null;
  }

  if (/^\d+-\d+$/.test(segment)) {
    const [start, end] = segment.split("-").map(Number);
    if (start < bounds.min || end > bounds.max) {
      return `${bounds.label} range must stay between ${bounds.min} and ${bounds.max}.`;
    }
    if (start > end) {
      return `${bounds.label} range start must be less than or equal to end.`;
    }
    return null;
  }

  return `${bounds.label} supports *, */n, numbers, ranges, and comma-separated lists.`;
}

export function validateCronField(value: string, bounds: CronFieldBounds): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return `${bounds.label} is required.`;
  }

  const segments = trimmed.split(",").map((segment) => segment.trim());
  if (segments.some((segment) => !segment)) {
    return `${bounds.label} contains an empty list item.`;
  }

  for (const segment of segments) {
    const error = validateSegment(segment, bounds);
    if (error) {
      return error;
    }
  }

  return null;
}

// A line is builder-compatible only if it parses AND every field passes numeric validation.
// @shortcuts, named tokens (JAN, sun), and range-steps (0-30/10) fail — the table renders
// those rows read-only (delete & recreate to change).
export function isBuilderCompatible(expr: string) {
  const parsed = parseCronExpr(expr);
  if (!parsed) {
    return false;
  }
  return FIELD_ORDER.every(
    (field) => !validateCronField(parsed.schedule[field], FIELD_CONFIG[field]),
  );
}

function parseSoleInteger(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  return Number(trimmed);
}

function parseStep(value: string): number | null {
  const match = value.trim().match(/^\*\/(\d+)$/);
  if (!match) {
    return null;
  }
  const step = Number(match[1]);
  return step >= 1 ? step : null;
}

function inRange(value: number, min: number, max: number) {
  return value >= min && value <= max;
}

function normalizeDayOfWeek(value: number) {
  return value === 7 ? 0 : value;
}

export function toCronSchedule(simple: SimpleSchedule): CronSchedule {
  const minute = simple.minute ?? 0;
  const hour = simple.hour ?? 0;
  const dayOfWeek = simple.dayOfWeek ?? 0;
  const dayOfMonth = simple.dayOfMonth ?? 1;
  const interval = simple.intervalMinutes ?? 5;

  switch (simple.kind) {
    case "every_minute":
      return { ...WILDCARD_SCHEDULE };
    case "every_n_minutes":
      return { ...WILDCARD_SCHEDULE, minute: `*/${interval}` };
    case "hourly":
      return { ...WILDCARD_SCHEDULE, minute: String(minute) };
    case "daily":
      return { ...WILDCARD_SCHEDULE, minute: String(minute), hour: String(hour) };
    case "weekly":
      return {
        ...WILDCARD_SCHEDULE,
        minute: String(minute),
        hour: String(hour),
        dayOfWeek: String(dayOfWeek),
      };
    case "monthly":
      return {
        ...WILDCARD_SCHEDULE,
        minute: String(minute),
        hour: String(hour),
        dayOfMonth: String(dayOfMonth),
      };
    case "custom":
      return { ...DEFAULT_SCHEDULE };
  }
}

export function fromCronSchedule(schedule: CronSchedule): SimpleSchedule {
  const minute = schedule.minute.trim();
  const hour = schedule.hour.trim();
  const dayOfMonth = schedule.dayOfMonth.trim();
  const month = schedule.month.trim();
  const dayOfWeek = schedule.dayOfWeek.trim();

  if (month !== "*") {
    return { kind: "custom" };
  }

  const minuteInt = parseSoleInteger(minute);
  const hourInt = parseSoleInteger(hour);
  const dayOfMonthInt = parseSoleInteger(dayOfMonth);
  const dayOfWeekInt = parseSoleInteger(dayOfWeek);
  const step = parseStep(minute);

  const hourWild = hour === "*";
  const dayOfMonthWild = dayOfMonth === "*";
  const dayOfWeekWild = dayOfWeek === "*";

  if (!dayOfMonthWild && !dayOfWeekWild) {
    return { kind: "custom" };
  }

  if (minute === "*" && hourWild && dayOfMonthWild && dayOfWeekWild) {
    return { kind: "every_minute" };
  }

  if (step !== null && hourWild && dayOfMonthWild && dayOfWeekWild) {
    return { kind: "every_n_minutes", intervalMinutes: step };
  }

  if (minuteInt !== null && hourWild && dayOfMonthWild && dayOfWeekWild) {
    if (!inRange(minuteInt, 0, 59)) {
      return { kind: "custom" };
    }
    return { kind: "hourly", minute: minuteInt };
  }

  if (minuteInt !== null && hourInt !== null && dayOfMonthWild && dayOfWeekWild) {
    if (!inRange(minuteInt, 0, 59) || !inRange(hourInt, 0, 23)) {
      return { kind: "custom" };
    }
    return { kind: "daily", minute: minuteInt, hour: hourInt };
  }

  if (minuteInt !== null && hourInt !== null && dayOfMonthWild && dayOfWeekInt !== null) {
    if (!inRange(minuteInt, 0, 59) || !inRange(hourInt, 0, 23) || !inRange(dayOfWeekInt, 0, 7)) {
      return { kind: "custom" };
    }
    return {
      kind: "weekly",
      minute: minuteInt,
      hour: hourInt,
      dayOfWeek: normalizeDayOfWeek(dayOfWeekInt),
    };
  }

  if (minuteInt !== null && hourInt !== null && dayOfMonthInt !== null && dayOfWeekWild) {
    if (!inRange(minuteInt, 0, 59) || !inRange(hourInt, 0, 23) || !inRange(dayOfMonthInt, 1, 31)) {
      return { kind: "custom" };
    }
    return {
      kind: "monthly",
      minute: minuteInt,
      hour: hourInt,
      dayOfMonth: dayOfMonthInt,
    };
  }

  return { kind: "custom" };
}

export function frequencyFromSchedule(schedule: CronSchedule): FrequencyValue {
  const simple = fromCronSchedule(schedule);
  if (simple.kind === "every_n_minutes") {
    if (simple.intervalMinutes === 5) return "every_5";
    if (simple.intervalMinutes === 10) return "every_10";
    if (simple.intervalMinutes === 15) return "every_15";
    if (simple.intervalMinutes === 30) return "every_30";
    return "custom";
  }
  return simple.kind;
}

export function applyFrequency(frequency: FrequencyValue, current: CronSchedule): CronSchedule {
  if (frequency === "custom") {
    return {
      minute: current.minute,
      hour: current.hour,
      dayOfMonth: current.dayOfMonth,
      month: current.month,
      dayOfWeek: current.dayOfWeek,
    };
  }

  const simple = fromCronSchedule(current);
  const minute = simple.minute ?? parseSoleInteger(current.minute) ?? 0;
  const hour = simple.hour ?? parseSoleInteger(current.hour) ?? 0;
  const dayOfWeek = simple.dayOfWeek ?? normalizeDayOfWeek(parseSoleInteger(current.dayOfWeek) ?? 0);
  const dayOfMonth = simple.dayOfMonth ?? parseSoleInteger(current.dayOfMonth) ?? 1;

  switch (frequency) {
    case "every_minute":
      return toCronSchedule({ kind: "every_minute" });
    case "every_5":
      return toCronSchedule({ kind: "every_n_minutes", intervalMinutes: 5 });
    case "every_10":
      return toCronSchedule({ kind: "every_n_minutes", intervalMinutes: 10 });
    case "every_15":
      return toCronSchedule({ kind: "every_n_minutes", intervalMinutes: 15 });
    case "every_30":
      return toCronSchedule({ kind: "every_n_minutes", intervalMinutes: 30 });
    case "hourly":
      return toCronSchedule({ kind: "hourly", minute });
    case "daily":
      return toCronSchedule({ kind: "daily", minute, hour });
    case "weekly":
      return toCronSchedule({ kind: "weekly", minute, hour, dayOfWeek });
    case "monthly":
      return toCronSchedule({ kind: "monthly", minute, hour, dayOfMonth });
  }
}

export function formatClockTime(hour: number, minute: number) {
  if (hour === 0 && minute === 0) {
    return "midnight";
  }
  if (hour === 12 && minute === 0) {
    return "noon";
  }
  const period = hour < 12 ? "AM" : "PM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, "0")} ${period}`;
}

export function formatHourLabel(hour: number) {
  const period = hour < 12 ? "AM" : "PM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12} ${period}`;
}

function weekdayLabel(dayOfWeek: number) {
  return WEEKDAY_OPTIONS[normalizeDayOfWeek(dayOfWeek)]?.label ?? "Sunday";
}

function ordinal(value: number) {
  const remainder = value % 100;
  if (remainder >= 11 && remainder <= 13) {
    return `${value}th`;
  }
  switch (value % 10) {
    case 1:
      return `${value}st`;
    case 2:
      return `${value}nd`;
    case 3:
      return `${value}rd`;
    default:
      return `${value}th`;
  }
}

export function describeCronSchedule(schedule: CronSchedule) {
  const simple = fromCronSchedule(schedule);

  switch (simple.kind) {
    case "every_minute":
      return "Every minute";
    case "every_n_minutes": {
      const interval = simple.intervalMinutes ?? 1;
      return interval === 1 ? "Every minute" : `Every ${interval} minutes`;
    }
    case "hourly": {
      const minute = simple.minute ?? 0;
      return minute === 0 ? "Every hour" : `Every hour at :${String(minute).padStart(2, "0")}`;
    }
    case "daily":
      return `Every day at ${formatClockTime(simple.hour ?? 0, simple.minute ?? 0)}`;
    case "weekly":
      return `Every ${weekdayLabel(simple.dayOfWeek ?? 0)} at ${formatClockTime(simple.hour ?? 0, simple.minute ?? 0)}`;
    case "monthly":
      return `Every month on the ${ordinal(simple.dayOfMonth ?? 1)} at ${formatClockTime(simple.hour ?? 0, simple.minute ?? 0)}`;
    case "custom": {
      const preset = QUICK_PRESETS.find((item) =>
        FIELD_ORDER.every((field) => item.schedule[field] === schedule[field]),
      );
      if (preset) {
        return preset.label;
      }
      return "Custom schedule";
    }
  }
}

export function describeCronScheduleSentence(schedule: CronSchedule) {
  const label = describeCronSchedule(schedule);
  if (fromCronSchedule(schedule).kind === "custom") {
    return "This will run on a custom schedule.";
  }
  return `This will run ${label.charAt(0).toLowerCase()}${label.slice(1)}.`;
}

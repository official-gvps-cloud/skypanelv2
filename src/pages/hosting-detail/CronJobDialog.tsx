import { useEffect, useRef, useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import {
  applyFrequency,
  composeCronExpr,
  DEFAULT_SCHEDULE,
  describeCronScheduleSentence,
  FIELD_CONFIG,
  FIELD_ORDER,
  formatHourLabel,
  FREQUENCY_OPTIONS,
  frequencyFromSchedule,
  fromCronSchedule,
  normalizeCronLine,
  parseCronExpr,
  toCronSchedule,
  validateCronField,
  WEEKDAY_OPTIONS,
  type CronFieldName,
  type CronSchedule,
  type FrequencyValue,
  type SimpleSchedule,
} from "./cronUtils";

interface CronJobDialogProps {
  initialExpr: string | null;
  onOpenChange: (open: boolean) => void;
  onSave: (expr: string) => void;
  open: boolean;
  saving: boolean;
}

type Errors = Partial<Record<CronFieldName | "command", string>>;

const COMMAND_STARTERS = {
  php: "/usr/bin/php /var/www/html/",
  url: "wget -q -O /dev/null https://",
} as const;

const HOUR_ITEMS = Array.from({ length: 24 }, (_, hour) => ({
  value: String(hour),
  label: formatHourLabel(hour),
}));
const MINUTE_ITEMS = Array.from({ length: 60 }, (_, minute) => ({
  value: String(minute),
  label: String(minute).padStart(2, "0"),
}));
const MONTH_DAY_ITEMS = Array.from({ length: 31 }, (_, day) => ({
  value: String(day),
  label: String(day),
}));

export default function CronJobDialog({
  initialExpr,
  onOpenChange,
  onSave,
  open,
  saving,
}: CronJobDialogProps) {
  const [schedule, setSchedule] = useState<CronSchedule>(DEFAULT_SCHEDULE);
  const [command, setCommand] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const commandRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    const parsed = initialExpr ? parseCronExpr(initialExpr) : null;
    const nextSchedule = parsed ? parsed.schedule : DEFAULT_SCHEDULE;
    setSchedule(nextSchedule);
    setCommand(parsed ? parsed.command : "");
    setErrors({});
    setAdvancedOpen(frequencyFromSchedule(nextSchedule) === "custom");
  }, [initialExpr, open]);

  const frequency = frequencyFromSchedule(schedule);
  const simple = fromCronSchedule(schedule);
  const previewLine = composeCronExpr(schedule, command);

  const showHourlyMinute = frequency === "hourly";
  const showClock = frequency === "daily" || frequency === "weekly" || frequency === "monthly";
  const showWeekday = frequency === "weekly";
  const showMonthDay = frequency === "monthly";

  const handleFrequencyChange = (value: string) => {
    const next = value as FrequencyValue;
    setSchedule((current) => applyFrequency(next, current));
    setErrors((current) => ({
      ...current,
      minute: undefined,
      hour: undefined,
      dayOfMonth: undefined,
      month: undefined,
      dayOfWeek: undefined,
    }));
    if (next === "custom") {
      setAdvancedOpen(true);
    }
  };

  const patchSimple = (patch: Partial<SimpleSchedule>) => {
    setSchedule((current) => {
      const currentSimple = fromCronSchedule(current);
      if (
        currentSimple.kind === "custom" ||
        currentSimple.kind === "every_minute" ||
        currentSimple.kind === "every_n_minutes"
      ) {
        return current;
      }
      return toCronSchedule({ ...currentSimple, ...patch });
    });
    setErrors((current) => ({
      ...current,
      minute: undefined,
      hour: undefined,
      dayOfMonth: undefined,
      dayOfWeek: undefined,
    }));
  };

  const handleFieldChange = (field: CronFieldName, value: string) => {
    const next = { ...schedule, [field]: value };
    setSchedule(next);
    if (frequencyFromSchedule(next) === "custom") {
      setAdvancedOpen(true);
    }
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const applyCommandStarter = (value: string) => {
    setCommand(value);
    setErrors((current) => ({ ...current, command: undefined }));
    queueMicrotask(() => commandRef.current?.focus());
  };

  const handleSave = () => {
    const nextErrors: Errors = {};
    for (const field of FIELD_ORDER) {
      const error = validateCronField(schedule[field], FIELD_CONFIG[field]);
      if (error) {
        nextErrors[field] = error;
      }
    }
    if (!command.trim()) {
      nextErrors.command = "Command is required.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      if (Object.keys(nextErrors).some((key) => key !== "command")) {
        setAdvancedOpen(true);
      }
      return;
    }

    onSave(normalizeCronLine(composeCronExpr(schedule, command)));
  };

  const hourValue = String(simple.hour ?? 0);
  const minuteValue = String(simple.minute ?? 0);
  const weekdayValue = String(simple.dayOfWeek ?? 0);
  const monthDayValue = String(simple.dayOfMonth ?? 1);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{initialExpr ? "Edit cron job" : "Add cron job"}</DialogTitle>
          <DialogDescription>
            Pick how often it should run, then what command to run.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <FieldGroup>
            <Field>
              <FieldLabel>When should this run?</FieldLabel>
              <Select value={frequency} onValueChange={handleFrequencyChange}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Choose how often" />
                </SelectTrigger>
                <SelectContent>
                  {FREQUENCY_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            {showHourlyMinute ? (
              <Field>
                <FieldLabel>At which minute?</FieldLabel>
                <Select value={minuteValue} onValueChange={(value) => patchSimple({ minute: Number(value) })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MINUTE_ITEMS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        :{item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}

            {showWeekday ? (
              <Field>
                <FieldLabel>On which day?</FieldLabel>
                <Select value={weekdayValue} onValueChange={(value) => patchSimple({ dayOfWeek: Number(value) })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WEEKDAY_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={String(option.value)}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}

            {showMonthDay ? (
              <Field>
                <FieldLabel>On which day of the month?</FieldLabel>
                <Select value={monthDayValue} onValueChange={(value) => patchSimple({ dayOfMonth: Number(value) })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MONTH_DAY_ITEMS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}

            {showClock ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Hour</FieldLabel>
                  <Select value={hourValue} onValueChange={(value) => patchSimple({ hour: Number(value) })}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {HOUR_ITEMS.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Minute</FieldLabel>
                  <Select value={minuteValue} onValueChange={(value) => patchSimple({ minute: Number(value) })}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MINUTE_ITEMS.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
            ) : null}

            <Field>
              <FieldLabel htmlFor="cron-command">What should it run?</FieldLabel>
              <div className="mb-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => applyCommandStarter(COMMAND_STARTERS.php)}
                >
                  PHP script
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => applyCommandStarter(COMMAND_STARTERS.url)}
                >
                  Open a URL
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => applyCommandStarter("")}
                >
                  Custom
                </Button>
              </div>
              <Input
                ref={commandRef}
                id="cron-command"
                value={command}
                onChange={(event) => {
                  setCommand(event.target.value);
                  setErrors((current) => ({ ...current, command: undefined }));
                }}
                placeholder="/usr/bin/php /var/www/html/script.php"
                className="font-mono"
              />
              <FieldDescription>
                The command your site should run on this schedule. Starters above fill a template you can finish.
              </FieldDescription>
              <FieldError>{errors.command}</FieldError>
            </Field>
          </FieldGroup>

          <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen} className="space-y-3">
            <CollapsibleTrigger className="inline-flex items-center gap-1 text-xs text-primary underline-offset-4 hover:underline">
              Advanced schedule
              <ChevronDown className={`h-3 w-3 transition-transform ${advancedOpen ? "rotate-180" : ""}`} />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="grid min-w-0 gap-3 sm:grid-cols-5">
                {FIELD_ORDER.map((field) => (
                  <Field key={field} className="min-w-0">
                    <FieldLabel htmlFor={`cron-${field}`}>{FIELD_CONFIG[field].label}</FieldLabel>
                    <Input
                      id={`cron-${field}`}
                      value={schedule[field]}
                      onChange={(event) => handleFieldChange(field, event.target.value)}
                      placeholder="*"
                      className="font-mono"
                    />
                    <FieldError>{errors[field]}</FieldError>
                  </Field>
                ))}
              </div>
            </CollapsibleContent>
          </Collapsible>

          <div className="space-y-2 rounded-lg border border-border/70 bg-muted/15 p-3">
            <p className="text-sm">{describeCronScheduleSentence(schedule)}</p>
            <div className="rounded-md border border-border/70 bg-background px-3 py-2 font-mono text-xs break-all text-muted-foreground">
              {previewLine || "—"}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" size="sm" onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 className="mr-1.5 h-3 w-3 animate-spin" /> : null}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

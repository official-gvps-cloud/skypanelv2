import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { ReactNode, useMemo, startTransition } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { useOrientation } from "@/hooks/use-orientation";
import { useVirtualKeyboard } from "@/hooks/use-virtual-keyboard";
import { useMobileAnimations } from "@/hooks/use-mobile-animations";
import { MobileStepNavigation } from "./mobile-step-navigation";

export interface DialogStackStep {
  id: string;
  title: string;
  description?: string;
  content: ReactNode;
  footer?: ReactNode;
}

export interface ResponsiveDialogStackProps {
  mobileLayout?: "fullscreen" | "sheet" | "adaptive";
  touchOptimized?: boolean;
}

interface DialogStackProps extends ResponsiveDialogStackProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  steps: DialogStackStep[];
  activeStep: number;
  onStepChange?: (index: number) => void;
  title?: string;
  description?: string;
  footer?: ReactNode;
}

function stepIndexLabel(index: number): string {
  return String(index + 1).padStart(2, "0");
}

function HorizontalStepProgress({
  steps,
  activeIndex,
  onStepChange,
}: {
  steps: DialogStackStep[];
  activeIndex: number;
  onStepChange?: (index: number) => void;
}) {
  return (
    <nav
      aria-label="Wizard steps"
      className="flex w-full items-start gap-1 overflow-x-auto pb-1"
    >
      {steps.map((step, index) => {
        const isActive = index === activeIndex;
        const isCompleted = index < activeIndex;
        return (
          <button
            key={step.id}
            type="button"
            onClick={() => {
              startTransition(() => {
                onStepChange?.(index);
              });
            }}
            className={cn(
              "group flex min-w-0 flex-1 flex-col items-center gap-1.5 rounded-md px-0.5 py-1 text-center outline-none transition-colors",
              "focus-visible:ring-2 focus-visible:ring-ring/50",
              onStepChange ? "cursor-pointer" : "cursor-default"
            )}
            aria-current={isActive ? "step" : undefined}
          >
            <div className="flex w-full items-center">
              <div
                className={cn(
                  "mx-auto flex size-7 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold tabular-nums sm:size-8 sm:text-xs",
                  isActive &&
                    "border-primary bg-primary text-primary-foreground",
                  isCompleted &&
                    !isActive &&
                    "border-primary/50 bg-primary/10 text-primary",
                  !isActive &&
                    !isCompleted &&
                    "border-border bg-muted text-muted-foreground group-hover:border-primary/40"
                )}
              >
                {isCompleted ? (
                  <Check className="size-3.5 sm:size-4" />
                ) : (
                  stepIndexLabel(index)
                )}
              </div>
            </div>
            <span
              className={cn(
                "line-clamp-2 w-full text-[10px] leading-tight sm:text-xs",
                isActive
                  ? "font-medium text-foreground"
                  : "text-muted-foreground"
              )}
            >
              {step.title}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

export function DialogStack({
  open,
  onOpenChange,
  steps,
  activeStep,
  onStepChange,
  title,
  description,
  footer,
  mobileLayout = "adaptive",
  touchOptimized = true,
}: DialogStackProps) {
  const isMobile = useIsMobile();
  const { orientation, isChanging } = useOrientation();
  const virtualKeyboard = useVirtualKeyboard();
  const {
    getAnimationClasses,
    getModalAnimationClasses,
    getScrollOptimizationClasses,
  } = useMobileAnimations();

  const clampedIndex = useMemo(() => {
    if (steps.length === 0) return 0;
    return Math.min(Math.max(activeStep, 0), steps.length - 1);
  }, [activeStep, steps.length]);

  const currentStep = steps[clampedIndex];
  const stepCountLabel =
    steps.length > 0
      ? `${stepIndexLabel(clampedIndex)} / ${stepIndexLabel(steps.length - 1)}`
      : "00 / 00";

  const contentStyle = useMemo(() => {
    if (!isMobile || !virtualKeyboard.isVisible) return {};

    return {
      maxHeight: `calc(100dvh - ${virtualKeyboard.height}px)`,
      paddingBottom: "0px",
    };
  }, [isMobile, virtualKeyboard.isVisible, virtualKeyboard.height]);

  if (isMobile) {
    const layoutClass =
      mobileLayout === "fullscreen"
        ? "!w-[100vw] !h-[100dvh] !max-w-[100vw] !max-h-[100dvh] !left-0 !top-0 !translate-x-0 !translate-y-0 !m-0"
        : mobileLayout === "sheet"
          ? "!w-[95vw] !max-w-[95vw] !h-[90dvh] !max-h-[90dvh] !left-[2.5vw] !top-[5dvh] !translate-x-0 !translate-y-0 !m-0"
          : "!w-[95vw] !max-w-[95vw] !h-[95dvh] !max-h-[95dvh] !left-[2.5vw] !top-[2.5dvh] !translate-x-0 !translate-y-0 !m-0";

    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className={cn(
            "!border-none !bg-transparent !p-0 !shadow-none !gap-0",
            layoutClass,
            mobileLayout === "fullscreen" && "!rounded-none",
            mobileLayout === "sheet" && "!rounded-t-sm !rounded-b-none",
            mobileLayout === "adaptive" && "!rounded-none",
            isChanging &&
              getAnimationClasses("transition-all duration-300 ease-in-out"),
            open && getModalAnimationClasses(true)
          )}
          hideCloseButton={mobileLayout === "fullscreen"}
          style={contentStyle}
        >
          <DialogTitle className="sr-only">{title || "Dialog"}</DialogTitle>
          <DialogDescription className="sr-only">
            {description || "Multi-step dialog for guided workflows"}
          </DialogDescription>
          <div
            className={cn(
              "flex h-full min-h-0 w-full flex-col overflow-hidden bg-background",
              orientation === "landscape" && "min-h-0",
              virtualKeyboard.isVisible && "pb-0"
            )}
          >
            <div
              className={cn(
                // Reserve right space for DialogContent's absolute close (top-2 right-2, size-7).
                // Prefer pl/pr over p/px so padding-right is never overridden.
                "shrink-0 border-b border-border bg-background pr-12",
                orientation === "portrait" ? "py-4 pl-4" : "py-2 pl-4",
                virtualKeyboard.isVisible && "py-2"
              )}
            >
              {(title || description) && (
                <div
                  className={cn(orientation === "portrait" ? "mb-4" : "mb-2")}
                >
                  {title && (
                    <h2
                      className={cn(
                        "font-semibold text-foreground",
                        orientation === "portrait"
                          ? "text-lg md:text-xl"
                          : "text-base md:text-lg"
                      )}
                    >
                      {title}
                    </h2>
                  )}
                  {description && !virtualKeyboard.isVisible && (
                    <p className="text-sm text-muted-foreground">
                      {description}
                    </p>
                  )}
                </div>
              )}

              <MobileStepNavigation
                steps={steps}
                activeStep={clampedIndex}
                onStepChange={onStepChange}
                touchOptimized={touchOptimized}
                showSwipeHint={false}
              />
            </div>

            <div
              className={cn(
                "min-h-0 flex-1 overflow-y-auto",
                virtualKeyboard.isVisible && "scroll-smooth",
                getScrollOptimizationClasses()
              )}
            >
              {currentStep && (
                <div
                  className={cn(
                    orientation === "portrait" && !virtualKeyboard.isVisible
                      ? "p-4 sm:p-6"
                      : "p-3 sm:p-4",
                    virtualKeyboard.isVisible && "pb-2"
                  )}
                >
                  <div
                    className={cn(
                      orientation === "portrait" && !virtualKeyboard.isVisible
                        ? "mb-4 sm:mb-6"
                        : "mb-3 sm:mb-4"
                    )}
                  >
                    <h3
                      className={cn(
                        "font-semibold text-foreground",
                        orientation === "portrait" && !virtualKeyboard.isVisible
                          ? "text-xl sm:text-2xl"
                          : "text-lg sm:text-xl"
                      )}
                    >
                      {currentStep.title}
                    </h3>
                    {currentStep.description && !virtualKeyboard.isVisible && (
                      <p
                        className={cn(
                          "mt-1 text-muted-foreground sm:mt-2",
                          orientation === "portrait"
                            ? "text-sm sm:text-base"
                            : "text-xs sm:text-sm"
                        )}
                      >
                        {currentStep.description}
                      </p>
                    )}
                    <span className="mt-2 block text-xs font-medium uppercase tracking-widest text-muted-foreground">
                      step {stepCountLabel}
                    </span>
                  </div>
                  <div
                    className={cn(
                      orientation === "portrait" && !virtualKeyboard.isVisible
                        ? "space-y-4 sm:space-y-6"
                        : "space-y-3 sm:space-y-4"
                    )}
                  >
                    {currentStep.content}
                  </div>
                </div>
              )}
            </div>

            {(currentStep?.footer || footer) && (
              <div
                className={cn(
                  "shrink-0 border-t border-border bg-background",
                  orientation === "portrait" && !virtualKeyboard.isVisible
                    ? "p-4 sm:p-6"
                    : "p-3 sm:p-4",
                  virtualKeyboard.isVisible && "px-4 py-2"
                )}
              >
                {currentStep?.footer || footer}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  // Desktop / tablet: viewport-bound shell; only step body scrolls.
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          // Override default Dialog max-w-sm + allow full-height flex column
          "flex w-[min(96vw,56rem)] max-w-none flex-col gap-0 overflow-hidden rounded-lg border border-border bg-background p-0 shadow-lg sm:max-w-none",
          // Cap height so the modal never grows past the viewport
          "max-h-[min(90dvh,900px)]",
          isChanging &&
            getAnimationClasses("transition-all duration-300 ease-in-out")
        )}
      >
        <DialogTitle className="sr-only">{title || "Dialog"}</DialogTitle>
        <DialogDescription className="sr-only">
          {description || "Multi-step dialog for guided workflows"}
        </DialogDescription>

        {/* Header — pr-12/pr-14 keeps "step NN / NN" clear of absolute Dialog close (top-2 right-2).
            Use pl/pr separately: sm:px-* would override pr and collide with the X. */}
        <div className="shrink-0 border-b border-border py-3 pl-4 pr-12 sm:py-4 sm:pl-6 sm:pr-14">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <div className="min-w-0 space-y-1">
              {title ? (
                <h2 className="text-base font-semibold tracking-tight text-foreground sm:text-lg">
                  {title}
                </h2>
              ) : null}
              {description ? (
                <p className="text-xs text-muted-foreground sm:text-sm">
                  {description}
                </p>
              ) : null}
            </div>
            <span className="shrink-0 text-[10px] font-medium uppercase tracking-widest text-muted-foreground sm:pt-1">
              step {stepCountLabel}
            </span>
          </div>
        </div>

        {/* Compact horizontal progress */}
        {steps.length > 0 ? (
          <div className="shrink-0 border-b border-border px-3 py-3 sm:px-6">
            <HorizontalStepProgress
              steps={steps}
              activeIndex={clampedIndex}
              onStepChange={onStepChange}
            />
          </div>
        ) : null}

        {/* Scrollable step body only */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
          {currentStep ? (
            <div className="space-y-4 sm:space-y-5">
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-foreground sm:text-lg">
                  {currentStep.title}
                </h3>
                {currentStep.description ? (
                  <p className="text-xs text-muted-foreground sm:text-sm">
                    {currentStep.description}
                  </p>
                ) : null}
              </div>
              <div className="space-y-4 sm:space-y-6">{currentStep.content}</div>
            </div>
          ) : null}
        </div>

        {/* Sticky footer */}
        {(currentStep?.footer || footer) && (
          <div className="shrink-0 border-t border-border bg-muted/20 px-4 py-3 sm:px-6 sm:py-4">
            {currentStep?.footer || footer}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

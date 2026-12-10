import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isTerminalEnd,
  openPlatformLogStream,
} from "../../src/lib/platformLogStream";

class FakeEventSource {
  static instances: FakeEventSource[] = [];

  url: string;
  withCredentials: boolean;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  closed = false;
  private listeners = new Map<string, Set<(event: MessageEvent) => void>>();

  constructor(url: string, init?: { withCredentials?: boolean }) {
    this.url = url;
    this.withCredentials = Boolean(init?.withCredentials);
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: MessageEvent) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: (event: MessageEvent) => void) {
    this.listeners.get(type)?.delete(listener);
  }

  close() {
    this.closed = true;
  }

  emit(type: string, data = "") {
    const event = { data } as MessageEvent;
    if (type === "message") {
      this.onmessage?.(event);
      return;
    }
    if (type === "error") {
      this.onerror?.(event as unknown as Event);
      return;
    }
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

function latestSource() {
  return FakeEventSource.instances[FakeEventSource.instances.length - 1];
}

describe("isTerminalEnd", () => {
  it("treats finished-deploy replay and final statuses as terminal", () => {
    expect(isTerminalEnd(JSON.stringify({ replay: true }))).toBe(true);
    expect(isTerminalEnd(JSON.stringify({ status: "succeeded" }))).toBe(true);
    expect(isTerminalEnd(JSON.stringify({ status: "failed" }))).toBe(true);
    expect(isTerminalEnd(JSON.stringify({ status: "cancelled" }))).toBe(true);
  });

  it("treats superseded ends as terminal", () => {
    // The agent killed this stream because a newer one replaced it —
    // reconnecting would race and kill the newer stream.
    expect(isTerminalEnd(JSON.stringify({ superseded: true }))).toBe(true);
    expect(isTerminalEnd(JSON.stringify({ superseded: true, error: undefined }))).toBe(true);
  });

  it("does not treat live-tail ends as terminal", () => {
    expect(isTerminalEnd("{}")).toBe(false);
    expect(isTerminalEnd(JSON.stringify({ error: "gone" }))).toBe(false);
    expect(isTerminalEnd(JSON.stringify({ status: "running" }))).toBe(false);
    expect(isTerminalEnd("not-json")).toBe(false);
    expect(isTerminalEnd("")).toBe(false);
  });
});

describe("openPlatformLogStream", () => {
  const originalEventSource = globalThis.EventSource;

  beforeEach(() => {
    FakeEventSource.instances = [];
    vi.useFakeTimers();
    (globalThis as { EventSource: typeof EventSource }).EventSource =
      FakeEventSource as unknown as typeof EventSource;
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalEventSource) {
      globalThis.EventSource = originalEventSource;
    } else {
      delete (globalThis as { EventSource?: typeof EventSource }).EventSource;
    }
  });

  it("closes on replay end without going offline or reconnecting", () => {
    const onEnd = vi.fn();
    const onOffline = vi.fn();
    const stop = openPlatformLogStream("/logs", { onEnd, onOffline });

    expect(FakeEventSource.instances).toHaveLength(1);
    latestSource().emit("end", JSON.stringify({ replay: true }));

    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onOffline).not.toHaveBeenCalled();
    expect(latestSource().closed).toBe(true);

    vi.advanceTimersByTime(6000);
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(onOffline).not.toHaveBeenCalled();
    stop();
  });

  it("closes on final deploy status without going offline or reconnecting", () => {
    for (const status of ["succeeded", "failed", "cancelled"] as const) {
      FakeEventSource.instances = [];
      const onEnd = vi.fn();
      const onOffline = vi.fn();
      const stop = openPlatformLogStream("/logs", { onEnd, onOffline });

      latestSource().emit("end", JSON.stringify({ status }));

      expect(onEnd).toHaveBeenCalledTimes(1);
      expect(onOffline).not.toHaveBeenCalled();
      expect(latestSource().closed).toBe(true);

      vi.advanceTimersByTime(6000);
      expect(FakeEventSource.instances).toHaveLength(1);
      stop();
    }
  });

  it("reconnects after a non-terminal live-tail end plus onerror", () => {
    const onEnd = vi.fn();
    const onOffline = vi.fn();
    const stop = openPlatformLogStream("/logs", { onEnd, onOffline });

    latestSource().emit("end", "{}");
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onOffline).not.toHaveBeenCalled();
    expect(latestSource().closed).toBe(false);

    latestSource().emit("error");
    expect(onOffline).toHaveBeenCalledTimes(1);
    expect(latestSource().closed).toBe(true);

    // First backoff step is 1s.
    vi.advanceTimersByTime(1000);
    expect(FakeEventSource.instances).toHaveLength(2);
    stop();
  });

  it("reconnects after a live-tail error end plus onerror", () => {
    const onEnd = vi.fn();
    const onOffline = vi.fn();
    const stop = openPlatformLogStream("/logs", { onEnd, onOffline });

    latestSource().emit("end", JSON.stringify({ error: "gone" }));
    latestSource().emit("error");

    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onOffline).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(FakeEventSource.instances).toHaveLength(2);
    stop();
  });

  it("goes offline and reconnects on onerror with no prior end", () => {
    const onEnd = vi.fn();
    const onOffline = vi.fn();
    const stop = openPlatformLogStream("/logs", { onEnd, onOffline });

    latestSource().emit("error");

    expect(onEnd).not.toHaveBeenCalled();
    expect(onOffline).toHaveBeenCalledTimes(1);
    expect(latestSource().closed).toBe(true);

    vi.advanceTimersByTime(1000);
    expect(FakeEventSource.instances).toHaveLength(2);
    stop();
  });

  it("fires onReset when a reconnect opens but not on the first open", () => {
    const onOpen = vi.fn();
    const onReset = vi.fn();
    const stop = openPlatformLogStream("/logs", { onOpen, onReset });

    latestSource().onopen?.({} as Event);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onReset).not.toHaveBeenCalled();

    latestSource().emit("error");
    vi.advanceTimersByTime(1000);
    expect(FakeEventSource.instances).toHaveLength(2);

    latestSource().onopen?.({} as Event);
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(onReset).toHaveBeenCalledTimes(1);
    stop();
  });

  it("ignores a late onerror after a terminal end", () => {
    const onEnd = vi.fn();
    const onOffline = vi.fn();
    const stop = openPlatformLogStream("/logs", { onEnd, onOffline });
    const source = latestSource();

    source.emit("end", JSON.stringify({ replay: true }));
    source.emit("error");

    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onOffline).not.toHaveBeenCalled();

    vi.advanceTimersByTime(6000);
    expect(FakeEventSource.instances).toHaveLength(1);
    stop();
  });

  it("closes on a superseded end without going offline or reconnecting", () => {
    const onEnd = vi.fn();
    const onOffline = vi.fn();
    const stop = openPlatformLogStream("/logs", { onEnd, onOffline });
    const source = latestSource();

    source.emit("end", JSON.stringify({ superseded: true }));

    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onOffline).not.toHaveBeenCalled();
    expect(source.closed).toBe(true);

    // The server already ended the response; the resulting onerror must be
    // swallowed instead of surfacing "offline" and scheduling a reconnect
    // that would kill whichever newer stream replaced this one.
    source.emit("error");
    expect(onOffline).not.toHaveBeenCalled();

    vi.advanceTimersByTime(6000);
    expect(FakeEventSource.instances).toHaveLength(1);
    stop();
  });

  it("closes a request that never opens and reconnects with backoff", () => {
    // The wedge repro: behind an HTTP/1.1 proxy a pending-forever SSE request
    // fires neither onopen nor onerror. The watchdog must close it.
    const onOffline = vi.fn();
    const onGiveUp = vi.fn();
    const stop = openPlatformLogStream("/logs", { onOffline, onGiveUp });

    vi.advanceTimersByTime(3999);
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(onOffline).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(latestSource().closed).toBe(true);
    expect(onOffline).toHaveBeenCalledTimes(1);
    expect(onGiveUp).not.toHaveBeenCalled();

    // First backoff step is 1s.
    vi.advanceTimersByTime(1000);
    expect(FakeEventSource.instances).toHaveLength(2);
    stop();
  });

  it("gives up after repeated failed connects instead of looping forever", () => {
    const onGiveUp = vi.fn();
    const handle = openPlatformLogStream("/logs", { onGiveUp });

    // 1 initial connect + 5 backoff reconnects, all never opening; the 6th
    // failure exhausts the budget.
    for (let i = 0; i < 6; i += 1) {
      vi.advanceTimersByTime(4000); // watchdog fires, schedules reconnect
      vi.advanceTimersByTime(15_000); // longest backoff step
    }
    expect(FakeEventSource.instances).toHaveLength(6);
    expect(onGiveUp).toHaveBeenCalledTimes(1);
    const afterGiveUp = FakeEventSource.instances.length;
    vi.advanceTimersByTime(60_000);
    expect(FakeEventSource.instances).toHaveLength(afterGiveUp);

    // reopen() restarts a given-up stream with a fresh budget.
    handle.reopen();
    expect(FakeEventSource.instances).toHaveLength(afterGiveUp + 1);
    latestSource().onopen?.({} as Event);
    expect(onGiveUp).toHaveBeenCalledTimes(1);
    handle();
  });

  it("resets the backoff budget after a successful open", () => {
    const onOpen = vi.fn();
    const handle = openPlatformLogStream("/logs", { onOpen });

    latestSource().onopen?.({} as Event);
    latestSource().emit("error");
    vi.advanceTimersByTime(1000); // first backoff step, not a longer one
    expect(FakeEventSource.instances).toHaveLength(2);

    latestSource().onopen?.({} as Event);
    latestSource().emit("error");
    vi.advanceTimersByTime(1000); // budget was reset by the open
    expect(FakeEventSource.instances).toHaveLength(3);
    handle();
  });

  it("parses meta frames into onMeta", () => {
    const onMeta = vi.fn();
    const stop = openPlatformLogStream("/logs", { onMeta });

    latestSource().emit("meta", JSON.stringify({ sources: ["all", "agent", "caddy"] }));
    latestSource().emit("meta", "not-json");

    expect(onMeta).toHaveBeenCalledTimes(1);
    expect(onMeta).toHaveBeenCalledWith(["all", "agent", "caddy"]);
    stop();
  });
});

function registerViteErrorLogger(): void {
  if (!import.meta.hot?.on) {
    return;
  }

  import.meta.hot.on("vite:error", (payload: unknown) => {
    const error = (payload as { err?: { message?: string; frame?: string } })?.err;
    if (!error) {
      return;
    }

    console.error([error.message, error.frame].filter(Boolean).join("\n"));
  });
}

registerViteErrorLogger();

export {};

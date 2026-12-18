// jsdom has no ResizeObserver. The app watches its own width with one, so the stub only needs the methods it calls.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

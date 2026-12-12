import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * Keeps one crash inside its page: the sidebar stays, the page shows what broke and a way back,
 * instead of the whole deck going blank. A new `resetKey` (another route) clears it.
 */
export class Boundary extends Component<
  { resetKey: string; fallback: (error: Error, reset: () => void) => ReactNode; children: ReactNode },
  { error: Error | null; key: string }
> {
  state = { error: null as Error | null, key: this.props.resetKey };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  static getDerivedStateFromProps(props: { resetKey: string }, state: { error: Error | null; key: string }) {
    return props.resetKey === state.key ? null : { error: null, key: props.resetKey };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("seamdeck: page crashed", error, info.componentStack);
  }

  render() {
    return this.state.error ? this.props.fallback(this.state.error, () => this.setState({ error: null })) : this.props.children;
  }
}

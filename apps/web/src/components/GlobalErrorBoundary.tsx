import { Component, type ErrorInfo, type ReactNode } from "react";

interface State {
  hasError: boolean;
  message: string;
}

export default class GlobalErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: unknown): State {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : "An unexpected error occurred.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Keep the details in the console for support; the fallback stays readable.
    console.error("Unhandled application error", error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="flex min-h-screen items-center justify-center bg-base-950 p-6">
        <div className="panel w-full max-w-lg p-6">
          <div className="text-[11px] font-semibold uppercase tracking-widest text-signal-red">Application error</div>
          <h1 className="mt-2 text-xl font-semibold text-ink-100">This screen could not be rendered</h1>
          <p className="mt-2 text-sm text-ink-400">
            The rest of the platform is still running. Reload this page, or return to your dashboard.
          </p>
          <p className="mt-3 rounded border border-base-600 bg-base-900 px-3 py-2 font-mono text-xs text-ink-300">
            {this.state.message}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
              Reload page
            </button>
            <button type="button" className="btn-secondary" onClick={() => window.location.assign("/")}>
              Go to dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }
}

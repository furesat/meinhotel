"use client";

import React from "react";
import { logSystemError } from "@/lib/system-error-logging";

type Props = {
  children: React.ReactNode;
  context?: string;
};

type State = {
  hasError: boolean;
};

export class GlobalErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    logSystemError({
      error_type: "UI_CRASH",
      message: error.message,
      stack_trace: [error.stack, errorInfo.componentStack].filter(Boolean).join("\n\n"),
      component_context: this.props.context ?? "GlobalErrorBoundary",
    });
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="flex min-h-[70vh] items-center justify-center bg-neutral-950 px-4 text-neutral-50">
          <section className="w-full max-w-lg rounded-3xl border border-neutral-800 bg-neutral-900/95 p-8 shadow-2xl shadow-black/40">
            <div className="mb-6 h-1 w-16 rounded-full bg-neutral-500" />
            <p className="text-xs font-semibold uppercase tracking-[0.35em] text-neutral-500">System interrupted</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-white">We’re sorry for the disruption.</h1>
            <p className="mt-4 text-sm leading-6 text-neutral-400">
              The application caught an unexpected interface error and reported it silently to system health logs.
              Reload the workspace to continue your PMS session.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-8 h-11 rounded-xl bg-white px-5 text-sm font-semibold text-neutral-950 transition hover:bg-neutral-200"
            >
              Reload Application
            </button>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}

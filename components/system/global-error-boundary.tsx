"use client";

import React from "react";
import { logSystemError } from "@/lib/system-error-logging";
import { reloadIfStaleDeployment } from "@/lib/system/stale-deployment";

type Props = {
  children: React.ReactNode;
  context?: string;
};

type State = {
  hasError: boolean;
};

export class GlobalErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  private handleWindowError = (event: ErrorEvent) => {
    if (reloadIfStaleDeployment(event.error ?? event.message)) return;
    const target = event.target as HTMLElement | null;
    const resourceUrl = target && "src" in target ? String((target as HTMLScriptElement | HTMLImageElement).src || "") : target && "href" in target ? String((target as HTMLLinkElement).href || "") : "";
    logSystemError({
      error_type: resourceUrl ? "RESOURCE_LOAD_ERROR" : "UI_RUNTIME_ERROR",
      message: event.message || (resourceUrl ? `Resource failed to load: ${resourceUrl}` : "Unhandled browser runtime error."),
      stack_trace: event.error instanceof Error ? event.error.stack ?? null : null,
      component_context: [this.props.context ?? "GlobalErrorBoundary", event.filename || resourceUrl, event.lineno ? `line ${event.lineno}` : null]
        .filter(Boolean)
        .join(" · "),
    });
  };

  private handleUnhandledRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    if (reloadIfStaleDeployment(reason)) return;
    logSystemError({
      error_type: "UNHANDLED_REJECTION",
      message: reason instanceof Error ? reason.message : typeof reason === "string" ? reason : "Unhandled promise rejection.",
      stack_trace: reason instanceof Error ? reason.stack ?? null : null,
      component_context: this.props.context ?? "GlobalErrorBoundary",
    });
  };

  componentDidMount() {
    window.addEventListener("error", this.handleWindowError, true);
    window.addEventListener("unhandledrejection", this.handleUnhandledRejection);
  }

  componentWillUnmount() {
    window.removeEventListener("error", this.handleWindowError, true);
    window.removeEventListener("unhandledrejection", this.handleUnhandledRejection);
  }

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    if (reloadIfStaleDeployment(error)) return;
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

export type SystemErrorType = "UI_CRASH" | "UI_RUNTIME_ERROR" | "API_ERROR" | "AUTH_ERROR" | "STATE_ERROR" | "SERVER_RENDER_ERROR" | "GLOBAL_RENDER_ERROR" | "UNHANDLED_REJECTION" | "RESOURCE_LOAD_ERROR" | "SERVER_ACTION_ERROR";

export type SystemErrorPayload = {
  error_type: SystemErrorType | string;
  message: string;
  stack_trace?: string | null;
  component_context?: string | null;
};

function normalizeError(error: unknown) {
  if (error instanceof Error) {
    return { message: error.message, stack: error.stack ?? null };
  }

  if (typeof error === "string") {
    return { message: error, stack: null };
  }

  return { message: JSON.stringify(error), stack: null };
}

export function logSystemError(payload: SystemErrorPayload) {
  if (typeof window === "undefined") return;

  const body = JSON.stringify({
    error_type: payload.error_type,
    message: payload.message || "Unknown system error",
    stack_trace: payload.stack_trace ?? null,
    component_context: payload.component_context ?? null,
  });

  const request = fetch("/api/system/error-log", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    keepalive: body.length < 60_000,
  });

  request.catch(() => undefined);
}

export async function withApiErrorLogging<T>(
  operation: () => Promise<T>,
  componentContext: string,
): Promise<T> {
  try {
    const result = await operation();
    const maybeError = result as { error?: unknown } | null;

    if (maybeError && "error" in maybeError && maybeError.error) {
      const normalized = normalizeError(maybeError.error);
      logSystemError({
        error_type: "API_ERROR",
        message: normalized.message,
        stack_trace: normalized.stack,
        component_context: componentContext,
      });
    }

    return result;
  } catch (error) {
    const normalized = normalizeError(error);
    logSystemError({
      error_type: "API_ERROR",
      message: normalized.message,
      stack_trace: normalized.stack,
      component_context: componentContext,
    });
    throw error;
  }
}

export async function withStateErrorLogging<T>(
  mutation: () => T | Promise<T>,
  componentContext: string,
): Promise<T> {
  try {
    return await mutation();
  } catch (error) {
    const normalized = normalizeError(error);
    logSystemError({
      error_type: "STATE_ERROR",
      message: normalized.message,
      stack_trace: normalized.stack,
      component_context: componentContext,
    });
    throw error;
  }
}

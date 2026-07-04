"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/submit-button";

type Action = (formData: FormData) => void | Promise<void>;

/**
 * Login / sign-up buttons that disable and show a spinner on the pressed button
 * while the Server Action runs, so the auth round-trip never feels like a dead
 * click and can't be double-submitted.
 */
export function LoginActions({ loginAction, signUpAction, loginLabel, signUpLabel }: { loginAction: Action; signUpAction: Action; loginLabel: string; signUpLabel: string }) {
  const { pending } = useFormStatus();
  const [which, setWhich] = useState<"login" | "signup" | null>(null);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Button type="submit" formAction={loginAction} disabled={pending} aria-busy={pending && which === "login"} onClick={() => setWhich("login")}>
        {pending && which === "login" ? <Spinner /> : null}
        {loginLabel}
      </Button>
      <Button type="submit" formAction={signUpAction} variant="secondary" disabled={pending} aria-busy={pending && which === "signup"} onClick={() => setWhich("signup")}>
        {pending && which === "signup" ? <Spinner /> : null}
        {signUpLabel}
      </Button>
    </div>
  );
}

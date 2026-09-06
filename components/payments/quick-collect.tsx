"use client";
import type { ComponentProps } from "react";
import { recordPayment } from "@/server/actions/payments";
import { QuickCollectForm } from "./quick-collect-form";

export function QuickCollect(props: Omit<ComponentProps<typeof QuickCollectForm>, "action">) {
  return <QuickCollectForm {...props} action={recordPayment} />;
}

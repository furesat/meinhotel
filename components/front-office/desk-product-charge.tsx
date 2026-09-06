'use client';
import { postDeskProductCharge } from '@/server/actions/folio';
import { DeskProductChargeForm, type DeskChargeProps } from './desk-product-charge-form';
export function DeskProductCharge(props: DeskChargeProps) {
  return <DeskProductChargeForm {...props} action={postDeskProductCharge}/>;
}

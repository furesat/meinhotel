/** Until a transactional backend persists these adjustments, preview is not payment. */
export function canPersistBarSettlement(input: {
  method: string;
  tipCents: number;
  splitMode: string | null;
  serviceCents: number;
  discountCents: number;
}): boolean {
  return ["cash", "card", "contactless", "room", "quick"].includes(input.method) &&
    input.tipCents === 0 && input.splitMode === null &&
    input.serviceCents === 0 && input.discountCents === 0;
}

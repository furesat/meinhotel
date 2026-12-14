import type { PaymentLike } from "./balances";

type DailyPayment = PaymentLike & { method: string };

/** Read all pages; never return a partial financial total after a failed request. */
export async function collectPaymentPages<T extends DailyPayment>(readPage: (from: number, to: number) => Promise<T[]>, pageSize = 500): Promise<T[]> {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) throw new Error("Invalid page size");
  const rows: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const page = await readPage(offset, offset + pageSize - 1);
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

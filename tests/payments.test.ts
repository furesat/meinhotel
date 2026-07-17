import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { invoiceBalance, netPaidCents, paymentStatus } from "../lib/payments/balances";
import { buildReservationFolioBalances } from "../lib/payments/folio";
import { NullFiscalizationProvider } from "../lib/fiscalization/null-provider";
import { readFileSync } from "node:fs";

describe("payments and fiscalization", () => {
  it("counts reservation deposits toward a later invoice balance", () => {
    const payments = [{ type: "charge" as const, amount_cents: 5_000 }];
    assert.equal(netPaidCents(payments), 5_000);
    assert.equal(invoiceBalance(12_000, payments), 7_000);
    assert.equal(paymentStatus(12_000, payments), "partially_paid");
  });
  it("settles and overpays invoices from charges minus refunds", () => {
    assert.equal(paymentStatus(10_000, [{ type: "charge", amount_cents: 10_000 }]), "paid");
    assert.equal(invoiceBalance(10_000, [{ type: "charge", amount_cents: 12_000 }, { type: "refund", amount_cents: 1_000 }]), -1_000);
    assert.equal(paymentStatus(10_000, [{ type: "charge", amount_cents: 12_000 }]), "overpaid");
  });
  it("treats folio discounts refunds payments and negative amounts as reservation credits", () => {
    const balances = buildReservationFolioBalances(
      [],
      [
        { reservation_id: "res-1", entry_type: "charge", amount_cents: 10_000 },
        { reservation_id: "res-1", entry_type: "discount", amount_cents: 1_000 },
        { reservation_id: "res-1", entry_type: "refund", amount_cents: 2_000 },
        { reservation_id: "res-1", entry_type: "payment", amount_cents: 3_000 },
        { reservation_id: "res-1", entry_type: "charge", amount_cents: -500 },
      ],
    );
    assert.deepEqual(balances["res-1"], {
      paid: 6_500,
      charges: 10_000,
      refunds: 0,
      balance: 3_500,
    });
  });
  it("NullProvider never signs or fakes fiscal receipts", async () => {
    const provider = new NullFiscalizationProvider();
    const result = await provider.signCashTransaction({ id: "payment-1", providerRequestKey: "payment:hotel:payment-1", type: "charge", method: "cash", amount_cents: 100, currency: "EUR", paid_at: "2026-01-01T00:00:00Z" });
    assert.equal(result.status, "not_fiscalized");
    assert.equal(result.signature, null);
    assert.equal((await provider.status()).ready, false);
  });
  it("migration enforces append-only payments and RLS", () => {
    const sql = readFileSync("supabase/migrations/202606200004_payments_fiscalization.sql", "utf8");
    assert.match(sql, /alter table public\.payments enable row level security/i);
    assert.match(sql, /before update or delete on public\.payments/i);
    assert.match(sql, /Payments are append-only/i);
    assert.match(sql, /amount_cents int not null check \(amount_cents > 0\)/i);
  });
  it("payment recording migration uses composite tenant links and narrowly granted RPCs", () => {
    const sql = readFileSync("supabase/migrations/202607170005_payment_recording_and_fiscalization_state_machine.sql", "utf8");
    assert.match(sql, /foreign key \(hotel_id, reservation_id\) references public\.reservations\(hotel_id, id\)/i);
    assert.match(sql, /foreign key \(hotel_id, invoice_id\) references public\.invoices\(hotel_id, id\)/i);
    assert.match(sql, /foreign key \(hotel_id, invoice_id\) references public\.invoices\(hotel_id, id\) on delete cascade/i);
    assert.match(sql, /payments_hotel_idempotency_key_unique[\s\S]*\(hotel_id, idempotency_key\)/i);
    assert.match(sql, /payment_idempotency_conflict[\s\S]*PT431/i);
    assert.match(sql, /create or replace function public\.create_pms_payment/i);
    assert.match(sql, /create or replace function public\.finalize_pms_payment_fiscalization/i);
    assert.match(sql, /grant execute on function public\.create_pms_payment[\s\S]*to authenticated/i);
    assert.match(sql, /grant execute on function public\.finalize_pms_payment_fiscalization[\s\S]*to service_role/i);
  });
  it("payment action uses the transaction RPC path and has no direct payment mutation", () => {
    const action = readFileSync("server/actions/payments.ts", "utf8");
    assert.match(action, /createPaymentTransaction\(/);
    assert.match(action, /claim_pms_payment_fiscalization/);
    assert.match(action, /finalize_pms_payment_fiscalization/);
    assert.doesNotMatch(action, /\.from\(["']payments["']\)\.insert\(/);
    assert.doesNotMatch(action, /\.from\(["']payments["']\)\.update\(/);
  });
  it("payment forms receive a key before submit and do not generate one in useEffect", () => {
    const form = readFileSync("components/payments/payment-form.tsx", "utf8");
    const quick = readFileSync("components/payments/quick-collect.tsx", "utf8");
    assert.match(form, /idempotencyKey: string/);
    assert.match(quick, /idempotencyKey: string/);
    assert.doesNotMatch(form, /useEffect|randomUUID|makeIdempotencyKey/);
    assert.doesNotMatch(quick, /useEffect|randomUUID/);
  });
});

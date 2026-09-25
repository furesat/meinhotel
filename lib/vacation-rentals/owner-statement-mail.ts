// Owner statement as an e-mail (pure builder): the summary lines and stays.

import { escapeHtml } from "@/lib/mail/booking-confirmation";
import type { OwnerStatement } from "@/lib/vacation-rentals/owner-statement";
import type { OwnerStatementStrings } from "@/lib/vacation-rentals/owner-statement-i18n";

export type StatementLine = { label: string; cents: number; strong?: boolean };

/** The summary block shared by the screen and the e-mail. */
export function statementLines(s: OwnerStatement, t: OwnerStatementStrings, money: (cents: number) => string): StatementLine[] {
  const pct = (n: number) => String(Number(n.toFixed(2)));
  return [
    { label: t.invoiced, cents: s.invoicedNetCents },
    { label: t.otherRevenue, cents: s.otherRevenueNetCents },
    { label: t.revenueNet, cents: s.revenueNetCents, strong: true },
    { label: t.commission.replace("{pct}", pct(s.commissionPercent)), cents: -s.commissionCents },
    { label: t.cleaning.replace("{n}", String(s.cleanings)).replace("{fee}", money(s.cleaningFeeCents)), cents: -s.cleaningCents },
    { label: t.expenses, cents: -s.expensesCents },
    { label: t.payout, cents: s.payoutCents, strong: true },
    { label: t.paid, cents: -s.alreadyPaidCents },
    { label: t.open, cents: s.openCents, strong: true },
  ];
}

export function buildOwnerStatementMail(input: {
  statement: OwnerStatement;
  t: OwnerStatementStrings;
  money: (cents: number) => string;
  propertyName: string;
  monthLabel: string;
  senderName: string;
}) {
  const { statement: s, t, money } = input;
  const subject = t.mailSubject.replace("{property}", input.propertyName).replace("{month}", input.monthLabel);
  const lines = statementLines(s, t, money);
  const stayRows = s.stays.map((st) => `${st.unit} · ${st.guest} · ${st.checkIn} – ${st.checkOut} · ${st.grossCents === null ? (st.source === "channel" ? t.sourceChannel : t.notInvoiced) : money(st.netCents ?? 0)}`);
  const text = [
    subject,
    "",
    ...lines.map((l) => `${l.label}: ${money(l.cents)}`),
    "",
    `${t.stays}:`,
    ...(stayRows.length ? stayRows : [t.noStays]),
    "",
    `${t.vat}: ${money(s.vatCents)}`,
    "",
    input.senderName,
  ].join("\n");
  const html = `<div style="font-family:system-ui,sans-serif;max-width:640px;margin:auto;color:#0f172a">
<h2 style="margin:0 0 12px">${escapeHtml(subject)}</h2>
<table style="width:100%;border-collapse:collapse;font-size:14px">${lines
    .map(
      (l) =>
        `<tr><td style="padding:4px 0;${l.strong ? "font-weight:700;border-top:1px solid #cbd5e1" : ""}">${escapeHtml(l.label)}</td><td style="padding:4px 0;text-align:right;${l.strong ? "font-weight:700;border-top:1px solid #cbd5e1" : ""}">${escapeHtml(money(l.cents))}</td></tr>`,
    )
    .join("")}</table>
<p style="font-size:12px;color:#64748b">${escapeHtml(t.vat)}: ${escapeHtml(money(s.vatCents))}</p>
<h3 style="margin:16px 0 6px;font-size:14px">${escapeHtml(t.stays)}</h3>
<ul style="font-size:13px;padding-left:18px">${(stayRows.length ? stayRows : [t.noStays]).map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>
<p style="font-size:12px;color:#64748b">${escapeHtml(input.senderName)}</p>
</div>`;
  return { subject, text, html };
}

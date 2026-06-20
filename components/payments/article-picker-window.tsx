import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PaymentStrings } from "@/lib/payments/i18n";

const groups = [
  "accommodation",
  "city tax",
  "food",
  "payments",
  "refunds",
  "extras",
];
const articles = [
  {
    name: "Accommodation",
    group: "accommodation",
    tax: "10%",
    price: "120.00",
  },
  { name: "City tax", group: "city tax", tax: "0%", price: "3.00" },
  { name: "Food", group: "food", tax: "10%", price: "18.00" },
  { name: "Bar payment", group: "payments", tax: "0%", price: "0.00" },
  { name: "Bank transfer", group: "payments", tax: "0%", price: "0.00" },
  { name: "Card payment", group: "payments", tax: "0%", price: "0.00" },
  { name: "Refund", group: "refunds", tax: "0%", price: "0.00" },
  { name: "Extra services", group: "extras", tax: "20%", price: "25.00" },
];

export function ArticlePickerWindow({ strings }: { strings: PaymentStrings }) {
  return (
    <div className="grid min-h-[70dvh] gap-4 lg:grid-cols-[13rem_1fr_18rem]">
      <aside className="rounded-2xl border bg-slate-50 p-3">
        <h3 className="font-semibold">Article groups</h3>
        <div className="mt-3 grid gap-1">
          {groups.map((group) => (
            <button
              key={group}
              type="button"
              className="rounded-xl px-3 py-2 text-left text-sm hover:bg-white"
            >
              {group}
            </button>
          ))}
        </div>
      </aside>
      <section className="rounded-2xl border p-3">
        <h3 className="font-semibold">Articles / items</h3>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {articles.map((item) => (
            <button
              key={item.name}
              type="button"
              className="rounded-xl border bg-white p-3 text-left hover:border-blue-300 hover:bg-blue-50"
            >
              <span className="font-semibold">{item.name}</span>
              <span className="mt-1 block text-xs text-muted-foreground">
                {item.group} · VAT {item.tax}
              </span>
            </button>
          ))}
        </div>
      </section>
      <aside className="rounded-2xl border bg-slate-50 p-3">
        <h3 className="font-semibold">Item information</h3>
        <dl className="mt-3 grid gap-2 text-sm">
          <Info label="Tax rate" value="10% / 20%" />
          <Info label="Standard price" value="by item" />
          <Info label="Price history" value="No changes loaded" />
        </dl>
      </aside>
      <form className="rounded-2xl border bg-white p-3 lg:col-span-3">
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_8rem_10rem_auto_auto]">
          <div>
            <Label htmlFor="article-date">{strings.date}</Label>
            <Input id="article-date" type="date" />
          </div>
          <div>
            <Label htmlFor="article-qty">Quantity</Label>
            <Input id="article-qty" type="number" defaultValue="1" />
          </div>
          <div>
            <Label htmlFor="article-amount">{strings.amount}</Label>
            <Input id="article-amount" defaultValue="0.00" />
          </div>
          <Button type="button">OK</Button>
          <Button type="button" variant="secondary">
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}
function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}

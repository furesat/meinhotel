import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h, useState, type ReactElement } from "react";
import { render, flush, typeInto, click, byTestId, text } from "./helpers/dom";
import { GuestPicker, type GuestPickerAdapters } from "../components/front-office/guest-picker";
import type { SelectedGuest } from "../lib/front-office/guest-selection";
import type { ReceptionGuestRow } from "../server/actions/guest-lookup";

// Component/DOM tests (#Part 15). GuestPicker takes injected adapters, so no
// server action runs — the DOM behaviour (search → select, create → auto-select,
// edit → retain, error handling, parent-state preservation) is exercised
// directly with @testing-library/react.

function row(over: Partial<ReceptionGuestRow> = {}): ReceptionGuestRow {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    hotel_id: "hotel-a",
    first_name: "Ada",
    last_name: "Lovelace",
    company_name: null,
    email: "ada@calc.example",
    phone: "+44 20 7946 0000",
    city: "London",
    nationality: "GB",
    date_of_birth: null,
    vip: false,
    blacklist: false,
    ...over,
  };
}

function makeAdapters(over: Partial<GuestPickerAdapters> = {}): GuestPickerAdapters {
  return {
    search: async () => ({ ok: true, guests: [row()] }),
    create: async () => ({ ok: true, guest: row({ first_name: "Ada", last_name: "New" }) }),
    update: async () => ({ ok: true, guest: row({ phone: "+44 111" }) }),
    load: async () => ({ ok: true, guest: row() }),
    ...over,
  };
}

type Spy = { last: SelectedGuest | null; count: number };

function mount(adapters: GuestPickerAdapters) {
  const spy: Spy = { last: null, count: 0 };
  function Wrapper(): ReactElement {
    const [selected, setSelected] = useState<SelectedGuest | null>(null);
    return h(
      "div",
      null,
      h("input", { key: "sibling", "data-testid": "sibling", defaultValue: "keep-me" }),
      h(GuestPicker, {
        key: "picker",
        hotelId: "hotel-a",
        value: selected,
        adapters,
        testId: "p1",
        fullCardHref: (id: string) => `/guests?selected=${id}`,
        onChange: (g: SelectedGuest | null) => {
          spy.last = g;
          spy.count += 1;
          setSelected(g);
        },
      }),
    );
  }
  const rendered = render(h(Wrapper));
  return { ...rendered, spy };
}

test("renders a search input, not a native select", () => {
  const ctx = mount(makeAdapters());
  assert.ok(byTestId(ctx.container, "p1-search"), "search input present");
  assert.equal(ctx.container.querySelector("select"), null, "no native select");
  ctx.unmount();
});

test("create → auto-selects the new guest in this slot", async () => {
  const ctx = mount(makeAdapters());
  typeInto(byTestId(ctx.container, "p1-search")!, "Ada New");
  const createBtn = byTestId(ctx.container, "p1-create")!;
  assert.ok(createBtn, "create row shown");
  click(createBtn);
  assert.ok(byTestId(ctx.container, "p1-editor"), "editor opened");
  click(byTestId(ctx.container, "p1-save")!);
  await flush();
  assert.equal(ctx.spy.count, 1, "onChange fired once");
  assert.ok(ctx.spy.last, "a guest is selected");
  assert.ok(byTestId(ctx.container, "p1-selected"), "selected card shown");
  ctx.unmount();
});

test("search → select an existing guest", async () => {
  const ctx = mount(makeAdapters());
  typeInto(byTestId(ctx.container, "p1-search")!, "Ada");
  await flush(320); // debounce + adapter resolve
  const result = byTestId(ctx.container, "p1-result");
  assert.ok(result, "a search result rendered");
  click(result!);
  assert.ok(ctx.spy.last, "guest selected from search");
  assert.match(text(byTestId(ctx.container, "p1-selected")!), /Ada/);
  ctx.unmount();
});

test("edit keeps the same slot selected and applies the update", async () => {
  const ctx = mount(makeAdapters());
  typeInto(byTestId(ctx.container, "p1-search")!, "Ada");
  click(byTestId(ctx.container, "p1-create")!);
  click(byTestId(ctx.container, "p1-save")!);
  await flush();
  const idBefore = ctx.spy.last?.id;
  click(byTestId(ctx.container, "p1-edit")!);
  await flush();
  assert.ok(byTestId(ctx.container, "p1-editor"), "edit editor opened");
  click(byTestId(ctx.container, "p1-save")!);
  await flush();
  assert.ok(ctx.spy.last, "still selected after edit");
  assert.equal(ctx.spy.last?.id, idBefore, "same guest id retained");
  ctx.unmount();
});

test("parent state (a sibling field) survives search/create/edit", async () => {
  const ctx = mount(makeAdapters());
  typeInto(byTestId(ctx.container, "sibling")!, "typed-by-user");
  typeInto(byTestId(ctx.container, "p1-search")!, "Ada");
  click(byTestId(ctx.container, "p1-create")!);
  click(byTestId(ctx.container, "p1-save")!);
  await flush();
  const sibling = byTestId(ctx.container, "sibling") as HTMLInputElement;
  assert.equal(sibling.value, "typed-by-user", "sibling field not reset by picker actions");
  ctx.unmount();
});

test("create error keeps the editor open and shows a message", async () => {
  const ctx = mount(makeAdapters({ create: async () => ({ ok: false, code: "error", error: "boom" }) }));
  typeInto(byTestId(ctx.container, "p1-search")!, "Ada");
  click(byTestId(ctx.container, "p1-create")!);
  click(byTestId(ctx.container, "p1-save")!);
  await flush();
  assert.ok(byTestId(ctx.container, "p1-editor"), "editor stays open on error");
  assert.match(text(ctx.container), /boom/, "error message shown");
  assert.equal(ctx.spy.last, null, "no selection on failed create");
  ctx.unmount();
});

// ── Context-aware editor (accompanying adult / child) ────────────────────────

function mountWithContext(context: { kind: "primary" | "adult" | "child"; showNationality?: boolean; showDateOfBirth?: boolean; showContact?: boolean }) {
  function Wrapper(): ReactElement {
    const [selected, setSelected] = useState<SelectedGuest | null>(null);
    return h(GuestPicker, {
      hotelId: "hotel-a",
      value: selected,
      adapters: makeAdapters(),
      testId: "ctx",
      context,
      onChange: setSelected,
    });
  }
  return render(h(Wrapper));
}

test("child create editor shows nationality + DOB and NEVER phone/email", () => {
  const ctx = mountWithContext({ kind: "child", showNationality: true, showDateOfBirth: true });
  typeInto(byTestId(ctx.container, "ctx-search")!, "Kid");
  click(byTestId(ctx.container, "ctx-create")!);
  assert.ok(byTestId(ctx.container, "ctx-nat"), "nationality field shown");
  assert.ok(byTestId(ctx.container, "ctx-dob"), "date of birth shown");
  assert.equal(byTestId(ctx.container, "ctx-email"), null, "no e-mail for a child");
  assert.equal(byTestId(ctx.container, "ctx-phone"), null, "no phone for a child");
  ctx.unmount();
});

test("accompanying adult create editor shows nationality, NEVER phone/email", () => {
  const ctx = mountWithContext({ kind: "adult", showNationality: true });
  typeInto(byTestId(ctx.container, "ctx-search")!, "Bob");
  click(byTestId(ctx.container, "ctx-create")!);
  assert.ok(byTestId(ctx.container, "ctx-nat"), "nationality field shown");
  assert.equal(byTestId(ctx.container, "ctx-dob"), null, "no DOB for an adult");
  assert.equal(byTestId(ctx.container, "ctx-email"), null, "no e-mail for an accompanying adult");
  assert.equal(byTestId(ctx.container, "ctx-phone"), null, "no phone for an accompanying adult");
  ctx.unmount();
});

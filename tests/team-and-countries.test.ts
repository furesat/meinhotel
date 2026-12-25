import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getCountryOptions, ISO_COUNTRY_CODES } from "../lib/countries";
import { countryCodeFromValue, countryLabel } from "../lib/geo/countries";

test("country codes are unique two-letter codes and include core markets", () => {
  assert.equal(new Set(ISO_COUNTRY_CODES).size, ISO_COUNTRY_CODES.length);
  for (const code of ISO_COUNTRY_CODES) assert.match(code, /^[A-Z]{2}$/);
  for (const code of ["AT", "TR", "DE", "CH", "GB", "US"]) {
    assert.ok((ISO_COUNTRY_CODES as readonly string[]).includes(code), `missing ${code}`);
  }
});

test("country options are complete and localized for every app language", () => {
  for (const language of ["de", "tr", "en"]) {
    const options = getCountryOptions(language);
    assert.equal(options.length, ISO_COUNTRY_CODES.length);
    const at = options.find(([code]) => code === "AT");
    assert.ok(at, "AT option missing");
    assert.ok(at![1].includes("(AT)"), "AT option should show localized name with code");
  }
});

test("every stored spelling of a country or nationality reads the same", () => {
  for (const stored of ["AT", "at", "Austria", "Austrian", "Österreich", "Avusturya"]) {
    assert.equal(countryLabel(stored, "de"), "Österreich", stored);
    assert.equal(countryLabel(stored, "en"), "Austria", stored);
    assert.equal(countryLabel(stored, "tr"), "Avusturya", stored);
  }
  assert.equal(countryCodeFromValue("Italien"), "IT");
  assert.equal(countryLabel("Greenlandic", "de"), "Grönland");
  assert.equal(countryLabel("staatenlos", "de"), "staatenlos", "unknown text is never changed");
  assert.equal(countryLabel(null, "de"), "");
});

test("member-add migration stays owner-gated, security definer, without service role", () => {
  const sql = readFileSync("supabase/migrations/202607020001_team_roles_member_add.sql", "utf8");
  assert.match(sql, /security definer/);
  assert.match(sql, /set search_path = public, pg_temp/);
  assert.match(sql, /auth\.uid\(\)/);
  assert.match(sql, /hm\.role = 'owner'/);
  assert.match(sql, /grant execute on function public\.add_hotel_member_by_email/);
  assert.doesNotMatch(sql, /service[_-]?role/i);
});

test("hotel member role catalog stays aligned between migration and validation", () => {
  const sql = readFileSync("supabase/migrations/202607020001_team_roles_member_add.sql", "utf8");
  const validation = readFileSync("lib/validations/settings.ts", "utf8");
  for (const role of ["owner", "manager", "front_office", "housekeeping", "accounting", "staff"]) {
    assert.match(sql, new RegExp(`'${role}'`), `migration missing role ${role}`);
    assert.match(validation, new RegExp(`"${role}"`), `validation missing role ${role}`);
  }
});

test("team member addition is owner-gated in the server action layer", () => {
  const actions = readFileSync("server/actions/settings.ts", "utf8");
  const fn = actions.slice(actions.indexOf("addMemberByEmailAction"));
  assert.ok(fn.includes("ensureOwner"), "addMemberByEmailAction must check owner role");
  assert.ok(fn.includes("add_hotel_member_by_email"), "must call the security definer function");
});

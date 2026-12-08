/**
 * What an import adds and what it replaces.
 *
 *   npx esbuild src/lib/csv.selfcheck.ts --bundle --format=esm \
 *     --platform=node --alias:@=./src --outfile=.selfcheck.mjs && node .selfcheck.mjs
 */
import assert from "node:assert/strict";

import {
  buildCsv,
  excelSafe,
  excelText,
  generateDiecastCsvTemplate,
  importDelta,
  importedPayment,
  parseCsvRows,
  parseCsvToDiecast,
} from "@/lib/csv";
import { CAR_CSV_COLUMNS } from "@/lib/car-columns";
import type { Diecast } from "@/lib/types";

const car = (id: string, name = id) => ({ id, name }) as Diecast;

// A file of cars the collection has never seen: all additions, nothing to restore.
assert.deepEqual(importDelta([car("A"), car("B")], []), { created: ["A", "B"], overwritten: [] });

// Re-importing an edited export: the row replaces what is there, and undoing it
// has to hand back the version that was replaced, not delete the car.
const mine = car("A", "Cadillac V-Series");
const edited = car("A", "Cadillac V-Series R #40 Dex");
const delta = importDelta([edited, car("C")], [mine]);
assert.deepEqual(delta.created, ["C"]);
assert.deepEqual(
  delta.overwritten.map((c) => c.name),
  ["Cadillac V-Series"],
);

// One id twice in the same file is still one car, counted once.
assert.deepEqual(importDelta([car("A"), car("A")], []), { created: ["A"], overwritten: [] });

console.log("csv: an import names what it adds and what it replaces.");

// The template ships with examples, and a file built from it usually still has
// them. They are not cars, and nobody should have to delete them first.
const template = generateDiecastCsvTemplate();
const parsed = parseCsvToDiecast(template);
assert.equal(parsed.cars.length, 0, "a template imports as no cars at all");
assert.equal(parsed.samples, 10, "and says how many examples it ignored");

// A real row beside them survives. Written through the column list rather than
// typed out, so reordering the columns cannot quietly move Honda into Model.
const ownRow = {
  make: "Honda",
  model: "Civic",
  year: "1990",
  brand: "Hot Wheels",
  assortment: "Mainline",
  carNumber: "12/250",
  colour: "Red",
  type: "Coupe",
  size: "1/64",
  spent: 120,
  mrp: 110,
  payment: "Paid",
  paid: 120,
  status: "In Hand",
  seller: "Roy J&R Kicks",
  rarity: "Normal",
} as unknown as Diecast;
const withReal = `${template}\n${buildCsv([ownRow], CAR_CSV_COLUMNS).split("\n")[1]}`;
const mixed = parseCsvToDiecast(withReal);
assert.equal(mixed.samples, 10);
assert.deepEqual(
  mixed.cars.map((c) => c.model),
  ["Civic"],
);

// The examples cover the shapes people get wrong: the three kinds of pack, a
// chase, a treasure hunt, a pre-order with money owed.
const rows = parseCsvRows(template).slice(1);
const at = CAR_CSV_COLUMNS.findIndex((c) => c.key === "assortment");
const assortments = rows.map((r) => r[at]);
for (const kind of ["2 Pack", "5 Pack", "Team Transport"]) {
  assert.ok(assortments.includes(kind), `template shows a ${kind}`);
}

console.log("csv: the template teaches, and the importer ignores what it taught with.");

// Excel reads "1:64" as a time and "2/10" as a date, so both leave marked as
// text and come back unmarked. Everything else is left alone — an apostrophe
// belongs to "'70 Dodge Charger" and is not a marker.
assert.equal(excelText("1:64"), "'1:64");
assert.equal(excelText("2/10"), "'2/10");
assert.equal(excelText("1372"), "1372");
assert.equal(excelText("KHMG319"), "KHMG319");
assert.equal(excelText(""), "");
assert.equal(excelSafe("'1:64"), "1:64");
assert.equal(excelSafe("'70 Dodge Charger"), "'70 Dodge Charger");

const marked = parseCsvToDiecast(
  `${template}\n${buildCsv([{ ...ownRow, size: "1:64", carNumber: "2/10" } as Diecast], CAR_CSV_COLUMNS).split("\n")[1]}`,
);
assert.equal(marked.cars[0].size, "1:64", "the marker is ours, not part of the size");
assert.equal(marked.cars[0].carNumber, "2/10");

console.log("csv: a scale and a collector number survive Excel.");

// A file silent about money: an order not yet here owes all of it; a car in hand is paid.
assert.deepEqual(importedPayment("", "", 1399, "Ordered"), { payment: "Pending", paid: 0 });
assert.deepEqual(importedPayment("", "", 1399, "In Hand"), { payment: "Paid", paid: 1399 });
// What the file says wins, and an explicit 0 stays 0 rather than becoming the cost.
assert.deepEqual(importedPayment("Paid", "", 1399, "Ordered"), { payment: "Paid", paid: 1399 });
assert.deepEqual(importedPayment("", "0", 1399, "In Hand"), { payment: "Pending", paid: 0 });
assert.deepEqual(importedPayment("", "₹500", 1399, "PO"), { payment: "Partial", paid: 500 });
{
  const [ordered, inHand] = parseCsvToDiecast(
    "Make,Model,Status,Cost\nMini,Cooper,Ordered,1399\nMini,Cooper S,In Hand,1399",
  ).cars;
  assert.equal(ordered.payment, "Pending");
  assert.equal(ordered.paid, 0);
  assert.equal(ordered.balance, 1399);
  assert.equal(inHand.payment, "Paid");
  assert.equal(inHand.balance, 0);
}

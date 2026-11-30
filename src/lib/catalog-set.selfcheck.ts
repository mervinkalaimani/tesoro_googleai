/**
 * Sets, as the catalogue really has them.
 *
 *   npx esbuild src/lib/catalog-set.selfcheck.ts --bundle --format=esm \
 *     --platform=node --alias:@=./src --outfile=.selfcheck.mjs && node .selfcheck.mjs
 */
import assert from "node:assert/strict";

import type { CatalogCar } from "@/lib/catalog";
import { setMates, setOf } from "@/lib/catalog-set";

const car = (p: Partial<CatalogCar> & { car_id: string }): CatalogCar =>
  ({
    brand: "Hot Wheels",
    make: "Toyota",
    model: "Supra",
    variant: "",
    colour: "",
    assortment: "Premium",
    series: "Car Culture",
    sub_series: "Power Trip",
    car_number: "",
    mrp: 599,
    name: "x",
    ...p,
  }) as CatalogCar;

// A Premium set is its series and sub-series; a number range is a set too.
assert.equal(setOf(car({ car_id: "a" }))?.label, "Car Culture · Power Trip");
assert.equal(
  setOf(car({ car_id: "a", series: "Boulevard", sub_series: "141 - 145" }))?.label,
  "Boulevard · 141 - 145",
);
// Numbered "n/6" within a series is a set of six; "142/250" is not a set.
assert.equal(
  setOf(car({ car_id: "a", sub_series: "", series: "JDM Legends", car_number: "6/6" }))?.label,
  "JDM Legends",
);
assert.equal(setOf(car({ car_id: "a", sub_series: "", car_number: "142/250" })), null);
// A series with no sub-series says nothing about a set.
assert.equal(setOf(car({ car_id: "a", sub_series: "" })), null);
// A dated drop is its date, whatever the series.
const d = setOf(
  car({ car_id: "a", brand: "Mini GT", series: "Liberty Walk", expected_date: "2027-06-10" }),
);
assert.ok(d?.key.startsWith("date|mini gt|2027-06-10"));
// An explicit Case / Mix beats both.
assert.equal(
  setOf(car({ car_id: "a", case_number: "2026 K Case", expected_date: "2027-06-10" }))?.label,
  "2026 K Case",
);

const me = car({ car_id: "me", make: "BMW", model: "M3" });
const key = setOf(me)!;
const cat = [
  me,
  car({ car_id: "b", make: "Ford", model: "Mustang SVO" }),
  car({ car_id: "c", make: "Nissan", model: "Skyline" }),
  car({ car_id: "other", make: "Audi", model: "R8", sub_series: "Road Trip" }), // another set
  car({ car_id: "box", make: "Audi", model: "TT", is_multipack: true }), // a box, not a car
];
assert.deepEqual(
  setMates(cat, key, me).map((m) => m.car.car_id),
  ["b", "c"],
  "the others in the set, not me, not a box, not another set",
);

// A Blister and its Box are one car in the set, shown once, in my box.
const pair = [
  car({
    car_id: "me",
    brand: "Mini GT",
    assortment: "Blister",
    expected_date: "2027-06-10",
    make: "Nissan",
    model: "GT-R",
  }),
  car({
    car_id: "x1",
    brand: "Mini GT",
    assortment: "Box",
    expected_date: "2027-06-10",
    make: "Honda",
    model: "NSX",
  }),
  car({
    car_id: "x2",
    brand: "Mini GT",
    assortment: "Blister",
    expected_date: "2027-06-10",
    make: "Honda",
    model: "NSX",
  }),
];
const m = setMates(pair, setOf(pair[0])!, pair[0]);
assert.deepEqual(
  m.map((x) => x.car.car_id),
  ["x2"],
);
assert.deepEqual(m[0].ids.sort(), ["x1", "x2"], "either entry being yours counts");

// The same car filed twice, as the catalogue really has it: one row, the numbered one.
const dupes = [
  car({
    car_id: "me",
    make: "Ford",
    model: "Mustang",
    variant: "SVO",
    name: "'84 Ford Mustang SVO",
  }),
  car({
    car_id: "d1",
    make: "Ford",
    model: "Mustang",
    variant: "SVO",
    year: "1984",
    car_number: "4/5",
  }), // me again
  car({ car_id: "e1", make: "BMW", model: "M3" }),
  car({ car_id: "e2", make: "BMW", model: "M3 (E46)", car_number: "1/5", image_url: "x" }),
  car({ car_id: "f1", make: "Jeep", model: "Grand Cherokee", year: "2019" }),
  car({ car_id: "f2", make: "Jeep", model: "Grand Cherokee Trackhawk", car_number: "5/5" }),
];
const dd = setMates(dupes, setOf(dupes[0])!, dupes[0]);
assert.deepEqual(
  dd.map((x) => x.car.car_id),
  ["e2", "f2"],
  "me is not offered; each car once, as its numbered entry",
);
assert.deepEqual(dd[0].ids, ["e1", "e2"]);
console.log("catalog-set ok");

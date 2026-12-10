/**
 *   npx esbuild src/lib/make-title.selfcheck.ts --bundle --format=esm \
 *     --platform=node --alias:@=./src --outfile=.selfcheck.mjs && node .selfcheck.mjs
 */
import assert from "node:assert/strict";
import { splitMakeTitle as s } from "@/lib/make-title";

assert.deepEqual(s("'99 Nissan Skyline GT-R", "Nissan"), { text: "Skyline GT-R", year: "'99" });
assert.deepEqual(s("1999 nissan Skyline", "Nissan"), { text: "Skyline", year: "1999" });
assert.deepEqual(s("Mercedes-Benz AMG GT", "Mercedes-Benz"), { text: "AMG GT", year: "" });
assert.deepEqual(s("BMW", "BMW"), { text: "", year: "" });
assert.equal(s("Minimum Speed", "Mini"), null); // a word that only starts with the make
assert.equal(s("Batmobile", "Batman"), null);
assert.equal(s("Skyline GT-R", ""), null);
console.log("make-title ok");

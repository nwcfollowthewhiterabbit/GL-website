import assert from "node:assert/strict";
import { createCatalogReads } from "../api/catalog-reads.mjs";

const work = [];
const reads = createCatalogReads((sql, params) => {
  const job = { sql, params, ...Promise.withResolvers() };
  work.push(job);
  return job.promise;
}, { parallel: 2, pending: 2, readers: 5 });

const first = reads.read("A", { page: 1 });
const same = reads.read("A", { page: 1 });
assert.equal(first, same);
const second = reads.read("A", { page: 2 });
const third = reads.read("B", { page: 1 });
const fourth = reads.read("C");
assert.equal(work.length, 2);
assert.deepEqual(work[1].params, { page: 2 });
await assert.rejects(reads.read("A", { page: 1 }), { code: "catalog_busy" });
assert.deepEqual(reads.stats(), { active: 2, queued: 2, readers: 5, started_total: 2,
  shared_total: 1, full_total: 1, expired_total: 0 });
work[0].reject(new Error("db offline"));
await assert.rejects(first, /db offline/);
await assert.rejects(same, /db offline/);
assert.equal(work[2].sql, "B");
const retry = reads.read("A", { page: 1 });
await assert.rejects(reads.read("D"), { code: "catalog_busy" }); // unique queue full
work[1].resolve(2);
assert.equal(await second, 2);
assert.equal(work[3].sql, "C");
work[2].resolve(3);
assert.equal(await third, 3);
assert.equal(work[4].sql, "A");
work[3].resolve(4);
work[4].resolve(5);
assert.deepEqual(await Promise.all([fourth, retry]), [4, 5]);
assert.equal(reads.stats().readers, 0);
const fresh = reads.read("A", { page: 1 });
const independent = reads.read("A", { page: 1 }, { share: false });
work[5].resolve(6);
work[6].resolve(7);
assert.deepEqual(await Promise.all([fresh, independent]), [6, 7]);

const gate = Promise.withResolvers();
let executions = 0;
const slow = createCatalogReads(() => {
  executions++;
  return gate.promise;
}, { parallel: 1, waitMs: 10 });
const running = slow.read("active");
const timeout = slow.read("queued");
const duplicate = slow.read("queued");
await assert.rejects(timeout, { code: "catalog_busy" });
await assert.rejects(duplicate, { code: "catalog_busy" });
assert.equal(slow.stats().expired_total, 1);
assert.equal(slow.stats().readers, 1);
gate.resolve("done");
await running;
assert.equal(executions, 1);
assert.equal(await slow.read("queued"), "done");
assert.equal(executions, 2);
assert.equal(slow.stats().active, 0);
const pricing = createCatalogReads(async (_sql, values) => values);
const base = { priceList: "Standard", currency: "FJD", priceDate: "2026-12-08" };
const variants = [base, { ...base, currency: "USD" }, { ...base, priceList: "Other" }, { ...base, priceDate: "2026-12-09" }];
assert.deepEqual(await Promise.all(variants.map(params => pricing.read("public", params))), variants);
assert.equal(pricing.stats().started_total, 4);
console.log("Catalog concurrency, sharing, expiry and recovery passed.");

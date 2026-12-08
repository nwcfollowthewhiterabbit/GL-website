import { createHash } from "node:crypto";
import { getErpPool } from "./erpnext-db.mjs";

// Only broad public catalogue SELECTs belong here. Queue before acquiring
// a DB connection, so sessions and exact SKU lookups can use the rest.
export function createCatalogReads(execute, { parallel = 2, pending = 16, readers = 64, waitMs = 15_000 } = {}) {
  const jobs = new Map();
  const queue = [];
  let active = 0;
  let waiting = 0;
  let started = 0;
  let shared = 0;
  let full = 0;
  let expired = 0;

  function busy() {
    return Object.assign(new Error("Catalog busy"), { code: "catalog_busy" });
  }

  function finish(job) {
    jobs.delete(job.key);
    waiting -= job.readers;
  }

  async function run(job) {
    clearTimeout(job.timer);
    active++;
    started++;
    try {
      job.resolve(await execute(job.sql, job.params));
    } catch (error) {
      job.reject(error);
    } finally {
      active--;
      finish(job);
      if (queue.length) void run(queue.shift());
    }
  }

  function read(sql, params = {}, { share = true } = {}) {
    // Bound values here are strings and integers. Never retain results after
    // completion, nor share a file publication decision between callers.
    const key = share ? createHash("sha256").update(JSON.stringify([sql, params])).digest("hex") : Symbol();
    const existing = jobs.get(key);
    if (waiting >= readers || (!existing && active >= parallel && queue.length >= pending)) {
      full++;
      return Promise.reject(busy());
    }
    waiting++;
    if (existing) {
      shared++;
      existing.readers++;
      return existing.promise;
    }
    const job = { key, sql, params, readers: 1, ...Promise.withResolvers() };
    jobs.set(key, job);
    if (active < parallel) {
      void run(job);
    } else {
      queue.push(job);
      job.timer = setTimeout(() => {
        queue.splice(queue.indexOf(job), 1);
        finish(job);
        expired++;
        job.reject(busy());
      }, waitMs);
    }
    return job.promise;
  }

  return {
    read,
    stats: () => ({ active, queued: queue.length, readers: waiting, started_total: started,
      shared_total: shared, full_total: full, expired_total: expired })
  };
}

const catalog = createCatalogReads((sql, params) => getErpPool().execute(sql, params));
export const readCatalog = catalog.read;
export const catalogReadStats = catalog.stats;

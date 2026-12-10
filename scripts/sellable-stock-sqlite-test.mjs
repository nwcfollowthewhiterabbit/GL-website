import { DatabaseSync } from "node:sqlite";
import { checkStockJoin, checkUnits } from "./sellable-stock-test.mjs";

checkUnits();
const db = new DatabaseSync(":memory:");
try {
  db.function("GREATEST", (a, b) => Math.max(a, b));
  await checkStockJoin((sql, params = {}) => db.prepare(sql).all(params));
  console.log("Single warehouse availability, holds, release, complete packs and mixed-unit demand passed.");
} finally {
  db.close();
}

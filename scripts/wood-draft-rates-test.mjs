import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { woodRateSql, woodDraftRates } from "../api/wood-draft-rates.mjs";
import { getErpPool } from "../api/erpnext-db.mjs";

const db = new DatabaseSync(":memory:");
db.exec(`
  CREATE TABLE tabItem(name TEXT, stock_uom TEXT, item_group TEXT);
  CREATE TABLE "tabItem Group"(name TEXT, website_price_list TEXT);
  CREATE TABLE "tabPrice List"(name TEXT, currency TEXT, selling INTEGER, enabled INTEGER);
  CREATE TABLE "tabItem Price"(item_code TEXT, price_list TEXT, currency TEXT, docstatus INTEGER,
    selling INTEGER, uom TEXT, min_qty INTEGER, customer TEXT, supplier TEXT, batch_no TEXT,
    valid_from TEXT, valid_upto TEXT, price_list_rate REAL, packing_unit INTEGER);
  INSERT INTO tabItem VALUES ('A','Case','Furniture'), ('B','Each','Furniture');
  INSERT INTO "tabItem Group" VALUES ('Furniture',NULL);
  INSERT INTO "tabPrice List" VALUES ('Standard Selling','FJD',1,1);
  INSERT INTO "tabItem Price" VALUES ('A','Standard Selling','FJD',0,1,NULL,1,NULL,NULL,NULL,NULL,NULL,25,1);
`);
const params = {sku0:"A",priceDate:"2026-12-10",priceList:"Standard Selling",currency:"FJD"};
const rows = () => db.prepare(woodRateSql(1)).all(params);
assert.equal(rows()[0].price,25);
assert.equal(rows()[0].uom,"Case");
for (const change of ["customer='Client'","supplier='Vendor'","batch_no='Lot'","uom='Each'",
  "price_list='Trade'","currency='USD'","docstatus=2","selling=0","min_qty=10",
  "valid_from='2026-12-11'","valid_upto='2026-12-09'","price_list_rate=0","price_list_rate=-1"]) {
  db.exec('SAVEPOINT sample; UPDATE "tabItem Price" SET '+change);
  assert.deepEqual(rows(),[],change);
  db.exec("ROLLBACK TO sample; RELEASE sample");
}
db.exec(`UPDATE "tabPrice List" SET enabled=0`);
assert.deepEqual(rows(),[]);
db.exec(`UPDATE "tabPrice List" SET enabled=1;
  UPDATE "tabItem Group" SET website_price_list='Other'`);
assert.deepEqual(rows(),[]);
db.exec(`UPDATE "tabItem Group" SET website_price_list='';
  INSERT INTO "tabItem Price" SELECT * FROM "tabItem Price";
  UPDATE "tabItem Price" SET price_list_rate=27,valid_from='2026-12-10',valid_upto='2026-12-10' WHERE rowid=2`);
assert.equal(rows()[0].price,27);
db.exec('INSERT INTO "tabItem Price" SELECT * FROM "tabItem Price" WHERE rowid=2');
assert.equal(rows().length,1);
db.exec('UPDATE "tabItem Price" SET price_list_rate=28 WHERE rowid=3');
assert.deepEqual(rows(),[]);
db.exec('UPDATE "tabItem Price" SET price_list_rate=27,packing_unit=3 WHERE rowid=3');
assert.deepEqual(rows(),[]);
db.exec('DELETE FROM "tabItem Price" WHERE rowid=3');
const pool=getErpPool();
pool.execute=async(sql,p)=>[db.prepare(sql).all({...p,priceDate:params.priceDate,priceList:params.priceList,currency:"FJD"})];
assert.equal((await woodDraftRates([{sku:"A",uom:"Each"}])).size,0);
const prices=await woodDraftRates([{sku:"A",uom:"Case"},{sku:"B",uom:"Each"}]);
assert.equal(prices.get("A").price,27);
assert.equal(prices.has("B"),false);
assert.equal((await woodDraftRates([])).size,0);
await pool.end();
db.close();
console.log("Wood draft prices checked against list, dates, unit, scope and conflicts.");

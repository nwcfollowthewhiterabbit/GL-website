import assert from "node:assert/strict";
import { resolveSellingLines } from "../api/quote-service.mjs";
import { sellableQuantity, stockJoin, stockParams } from "../api/sellable-stock.mjs";

const sku = "GL-WEB-E2E-stock";
const offer = { sku, item_name: sku, sales_uom: "Each", stock_uom: "Each", uom: "Each",
  price: 2, conversion_factor: "1.000000000", packing_unit: 1, available_quantity: "4.000000000" };
const check = (lines, offers) => resolveSellingLines(lines.map(line => ({ sku, ...line })), new Map([[sku, offers]])).validLines;
export function checkUnits() {
  const one = (qty, overrides = {}) => check([{ qty }], [{ ...offer, ...overrides }])[0];
  assert.equal(one(4).fulfillmentStatus, "in_stock");
  assert.equal(one(5).fulfillmentStatus, "low_stock");
  assert.equal(one(1, { available_quantity: 0 }).fulfillmentStatus, "special_order");
  assert.equal(one(6, { packing_unit: 6 }).fulfillmentStatus, "special_order");
  assert.equal(one(6, { packing_unit: 6, available_quantity: 49 }).availableQuantity, 48);
  assert.equal(one(2, { conversion_factor: "2.000000001" }).availableQuantity, 1);
  assert.equal(one(3, { conversion_factor: "0.100000000", available_quantity: "0.300000000" }).fulfillmentStatus, "in_stock");
  const box = { ...offer, uom: "Box", conversion_factor: 3 };
  for (const [qty, expected] of [[1, "in_stock"], [2, "low_stock"]]) {
    const lines = check([{ qty, uom: "Each" }, { qty: 1, uom: "Box" }], [offer, box]);
    assert.deepEqual(lines.map(line => line.fulfillmentStatus), [expected, expected]);
  }
}

// Both SQLite unit tests and the disposable MariaDB in CI exercise the actual join.
// Call only on the isolated test databases. No live table is created or changed.
export async function checkStockJoin(execute) {
  await execute("CREATE TEMPORARY TABLE tabWarehouse(name VARCHAR(100), company VARCHAR(100), disabled INT, is_group INT, is_rejected_warehouse INT, warehouse_type VARCHAR(40))");
  await execute("CREATE TEMPORARY TABLE tabBin(item_code VARCHAR(100), warehouse VARCHAR(100), actual_qty DECIMAL(21,9), reserved_stock DECIMAL(21,9), reserved_qty DECIMAL(21,9))");
  await execute(`INSERT INTO tabWarehouse VALUES
    ('A','GL',0,0,0,'Transit'), ('B','GL',0,0,0,''), ('FLOOR SHOWROOM','GL',0,0,0,''),
    ('disabled','GL',1,0,0,''), ('group','GL',0,1,0,''), ('reject','GL',0,0,1,''), ('foreign','Other',0,0,0,'')`);
  await execute(`INSERT INTO tabBin VALUES
    ('x','A',10,6,6), ('x','B',3,0,0), ('x','FLOOR SHOWROOM',100,0,0),
    ('x','disabled',100,0,0), ('x','group',100,0,0), ('x','reject',100,0,0), ('x','foreign',100,0,0),
    ('all-held','A',4,4,0), ('short','A',1,3,0), ('legacy','B',8,NULL,5)`);
  async function quantities(options = {}, params = {}) {
    const rows = await execute(`SELECT i.name, IFNULL(stock.free_qty, 0) available_quantity
      FROM (SELECT 'x' name UNION ALL SELECT 'all-held' UNION ALL SELECT 'short'
            UNION ALL SELECT 'legacy' UNION ALL SELECT 'missing') i ${stockJoin(options)}`,
      { ...stockParams(), stockCompany: "GL", ...params });
    return Object.fromEntries(rows.map(row => [row.name, sellableQuantity({ ...offer, ...row })]));
  }
  const empty = { x: 0, "all-held": 0, short: 0, legacy: 0, missing: 0 };
  assert.deepEqual(await quantities(), { ...empty, x: 4, legacy: 8 });
  assert.deepEqual(await quantities({ exactSku: true }, { exactSku: "x" }), { ...empty, x: 4 });
  assert.deepEqual(await quantities({ skuCount: 2 }, { sku0: "x", sku1: "legacy" }), { ...empty, x: 4, legacy: 8 });
  await execute("UPDATE tabBin SET reserved_stock=10 WHERE item_code='x' AND warehouse='A'");
  assert.equal((await quantities()).x, 3);
  await execute("UPDATE tabBin SET reserved_stock=0 WHERE item_code='x' AND warehouse='A'");
  assert.equal((await quantities()).x, 10);
  await execute("DROP TABLE tabBin");
  await execute("DROP TABLE tabWarehouse");
}

import assert from "node:assert/strict";
import { resolveSellingLines } from "../api/quote-service.mjs";
import { sellableQuantity, stockJoin, stockOfferSql, stockParams } from "../api/sellable-stock.mjs";

const sku = "GL-WEB-E2E-stock";
const offer = { sku, item_name: sku, sales_uom: "Each", stock_uom: "Each", uom: "Each",
  price: 2, conversion_factor: "1.000000000", packing_unit: 1, available_quantity: "4.000000000" };
const check = (lines, offers) => resolveSellingLines(lines.map(line => ({ sku, ...line })), new Map([[sku, offers]])).validLines;
export function checkUnits() {
  const one = (qty, overrides = {}) => check([{ qty }], [{ ...offer, ...overrides }])[0];
  assert.equal(one(4).fulfillmentStatus, "in_stock");
  assert.equal(one(5).fulfillmentStatus, "low_stock");
  assert.equal(one(1, { available_quantity: 0 }), undefined);
  assert.equal(one(6, { packing_unit: 6 }), undefined);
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
    ('Bulk warehouse-shop 1 - GL','GL',0,0,0,'Transit'), ('Showroom - GL','GL',0,0,0,''),
    ('Shop 2 Bulk Warehouse - GL','GL',1,0,0,''), ('Shop 3 Bulk Warehouse - GL','GL',0,1,0,''),
    ('Shop 8 Bulk Warehouse - GL','GL',0,0,1,''), ('Shop 6 Bulk Warehouse - GL','GL',0,0,0,''),
    ('Furniture Showroom (Upstairs) - GL','GL',0,0,0,''), ('Master - GL','GL',0,0,0,'')`);
  await execute(`INSERT INTO tabBin VALUES
    ('x','Bulk warehouse-shop 1 - GL',10,6,6), ('x','Showroom - GL',3,0,0),
    ('x','Shop 2 Bulk Warehouse - GL',90,0,0), ('x','Shop 3 Bulk Warehouse - GL',70,0,0),
    ('x','Shop 8 Bulk Warehouse - GL',60,0,0), ('x','Shop 6 Bulk Warehouse - GL',600,0,0),
    ('x','Furniture Showroom (Upstairs) - GL',100,0,0), ('x','Master - GL',100,0,0),
    ('all-held','Bulk warehouse-shop 1 - GL',4,4,0), ('short','Bulk warehouse-shop 1 - GL',1,3,0),
    ('legacy','Showroom - GL',8,NULL,5)`);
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
  await execute("UPDATE tabBin SET reserved_stock=10 WHERE item_code='x' AND warehouse='Bulk warehouse-shop 1 - GL'");
  assert.equal((await quantities()).x, 3);
  await execute("UPDATE tabBin SET reserved_stock=0 WHERE item_code='x' AND warehouse='Bulk warehouse-shop 1 - GL'");
  assert.equal((await quantities()).x, 10);
  assert.deepEqual(await quantities({}, { stockCompany: "Other" }), empty);
  await execute("UPDATE tabWarehouse SET disabled=0, is_group=0, is_rejected_warehouse=0");
  assert.equal((await quantities()).x, 90);
  await execute("UPDATE tabWarehouse SET disabled=1 WHERE name='Shop 2 Bulk Warehouse - GL'");
  assert.equal((await quantities()).x, 70);
  await execute("UPDATE tabWarehouse SET disabled=1 WHERE name='Shop 3 Bulk Warehouse - GL'");
  assert.equal((await quantities()).x, 60);

  // Test the SQL used for paging, SKU lookups, category counts and quote checks.
  const policy = stockOfferSql({ website_stock_display_override: true }, { website_stock_display: true });
  const listed = async (pack, override = "", group = "Availability") => {
    const rows = await execute(`SELECT i.name FROM (SELECT 'legacy' name, :override website_stock_display_override) i
      CROSS JOIN (SELECT :display website_stock_display) ig
      CROSS JOIN (SELECT 2 conversion_factor, :pack packing_unit) price
      ${stockJoin()} WHERE ${policy}`, { ...stockParams(), stockCompany: "GL", override, display: group, pack });
    return rows.length;
  };
  assert.equal(await listed(4), 1);
  assert.equal(await listed(5), 0);
  assert.equal(await listed(1, "Special Order"), 0);
  assert.equal(await listed(1, "", "Special Order"), 0);
  assert.equal(await listed(1, "Availability", "Special Order"), 1);
  await execute("UPDATE tabBin SET reserved_stock=8 WHERE item_code='legacy'");
  assert.equal(await listed(1), 0);
  await execute("DROP TABLE tabBin");
  await execute("DROP TABLE tabWarehouse");
}

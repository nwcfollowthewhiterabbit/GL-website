import test from "node:test";
import assert from "node:assert/strict";
import { accountPrices, matchRates, standardVat } from "../api/trade-prices.mjs";

test("unsigned requests cannot select a customer price list or read the private offer set", async () => {
  const result = await accountPrices({ priceList: "High Priority", customer: "other" }, () => assert.fail());
  assert.deepEqual(result, { assigned: false, prices: [] });
});

test("only exact public units with matching packs can receive a private rate", () => {
  const sample = { sku: "A", uom: "Each", packing: 6, net: "4.25" };
  const result = matchRates([{ sku: "A", uom: "Each", packingUnit: 6 }, { sku: "B", uom: "Case" }], [
    sample, { ...sample, packing: 1 }, { ...sample, uom: "Case" }, { ...sample, sku: "Hidden" },
    { ...sample, net: "0" }, { sku: "B", uom: "Case", packing: 0, net: 12 }
  ]);
  assert.deepEqual(result, [{sku:"A", uom:"Each", net:4.25}, {sku:"B", uom:"Case", net:12}]);
});

test("VAT requires a single active, exclusive VAT row for the right company", () => {
  const tax = { rate: 12.5, charge_type: "On Net Total", included_in_print_rate: 0, account_head: "VAT - GL" };
  const t = { company: "Store", is_default: 1, disabled: 0, taxes: [tax] };
  assert.equal(standardVat(t, "Store"), 12.5);
  for (const variant of [{company:"Other"}, {disabled:1}, {taxes:[tax,tax]}, {taxes:[]},
    {taxes:[{...tax,included_in_print_rate:1}]}, {taxes:[{...tax,account_head:"Freight"}]}]) {
    assert.equal(standardVat({...t,...variant}, "Store"), null);
  }
});

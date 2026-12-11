// Run the actual list/detail predicates against isolated relational fixtures.
// CI uses in-memory SQLite. The same fixture also runs unchanged against a
// disposable MariaDB schema for release checks. Never point it at an ERP site.
import assert from "node:assert/strict";
import { getErpPool } from "../api/erpnext-db.mjs";
import {
  getCustomerProfileForAccount, getCustomerQuotesForAccount, getCustomerOrdersForAccount,
  getCustomerInvoicesForAccount, getAccountQuotationDetail, getAccountOrderDetail, getAccountInvoiceDetail
} from "../api/account-service.mjs";
import { createPaymentSessionForAccount, paymentStatusForAccount } from "../api/payment-orchestration-service.mjs";

const docs = "name company docstatus status creation currency grand_total contact_person contact_email";
const lines = "name parent parenttype parentfield idx item_code item_name description qty uom stock_uom rate amount";
const schema = {
  Customer: "name customer_name customer_group territory customer_type customer_primary_contact email_id website_origin",
  Contact: "name email_id user is_primary_contact mobile_no phone",
  "Contact Email": "parent parenttype email_id",
  "Dynamic Link": "parent parenttype link_doctype link_name",
  "Website Customer Credential": "name creation email customer enabled",
  Quotation: docs + " quotation_to party_name transaction_date valid_till order_type website_customer_email website_payload website_quote_id website_source enq_det",
  "Sales Order": docs + " customer customer_name transaction_date delivery_date per_delivered per_billed delivery_status billing_status po_no po_date",
  "Sales Invoice": docs + " customer customer_name posting_date due_date party_account_currency outstanding_amount po_no po_date",
  "Quotation Item": lines,
  "Sales Order Item": lines + " prevdoc_docname quotation_item delivery_date delivered_qty billed_amt",
  "Sales Invoice Item": lines + " sales_order so_detail"
};
const tables = ["Quotation", "Sales Order", "Sales Invoice"];
const alice = { email: "alice@example.test", customer: "ACME" };
const bob = { ...alice, email: "bob@example.test" };
const role = { ...alice, email: "orders@example.test" };
const registered = "2025-01-01 00:00:00.000000";
const separate = { email: "shared@example.test", customer: "Private web profile" };
const other = { ...alice, customer: "Elsewhere" };
const direct = { contact_person: "Alice", contact_email: alice.email.toUpperCase() };
const foreign = { contact_person: "Bob", contact_email: bob.email };

export async function seedOwnership(execute) {
  for (const [table, fields] of Object.entries(schema)) {
    const columns = fields.split(" ").map(f => "\x60" + f + "\x60 " +
      (["enabled", "docstatus", "is_primary_contact", "idx"].includes(f) ? "INT" : "VARCHAR(255)"));
    await execute(`CREATE TABLE \`tab${table}\` (${columns.join(", ")})`);
  }
  const add = (table, row) => execute(
    `INSERT INTO \`tab${table}\` (${Object.keys(row).join(",")}) VALUES (${Object.keys(row).map(k => ":" + k).join(",")})`, row);
  await add("Customer", { name: "ACME", customer_type: "Company", customer_primary_contact: "Bob", email_id: bob.email });
  await add("Customer", { name: "Elsewhere", customer_type: "Individual" });
  await add("Customer", {name: separate.customer, customer_type: "Company", website_origin: "web-signup:" + separate.email});
  for (const name of ["Shared One", "Shared Two"]) {
    await add("Contact", {name, email_id: separate.email});
    await add("Dynamic Link", {parent: name, parenttype: "Contact", link_doctype: "Customer", link_name: "ACME"});
  }
  for (const account of [alice, bob, role, other, separate]) {
    await add("Website Customer Credential", { ...account, name: account.email, creation: registered, enabled: 1 });
  }
  for (const [name, { email }] of [["Alice", alice], ["Bob", bob], ["Team", role]]) {
    await add("Contact", { name, email_id: email, mobile_no: name + "-phone" });
    await add("Dynamic Link", { parent: name, parenttype: "Contact", link_doctype: "Customer", link_name: "ACME" });
  }
  await add("Dynamic Link", { parent: "Alice", parenttype: "Contact", link_doctype: "Customer", link_name: "Elsewhere" });

  async function doc(kind, name, values, sources = [null]) {
    const table = tables[kind];
    await add(table, {
      name, creation: "2026-01-01 00:00:00.000000", company: "GL", docstatus: 1, currency: "FJD", grand_total: 40,
      ...(kind ? { customer: "ACME" } : { party_name: "ACME", quotation_to: "Customer" }),
      ...(kind === 2 ? { status: "Unpaid", outstanding_amount: 40, party_account_currency: "FJD" } : {}), ...values
    });
    for (const [idx, source] of sources.entries()) {
      const [parent, child] = kind === 1 ? ["prevdoc_docname", "quotation_item"] : ["sales_order", "so_detail"];
      await add(table + " Item", {
        name: name + "-" + idx, parent: name, parenttype: table, parentfield: "items", idx, qty: 1,
        item_code: name, item_name: name, rate: 40, amount: 40,
        ...(source ? { [parent]: source, [child]: source + "-0" } : {})
      });
    }
  }
  const web = (account, id, owner = { id: account.email, customer: account.customer, registered }) => ({
    website_customer_email: account.email, website_source: "greenleaf-storefront", website_quote_id: id,
    website_payload: JSON.stringify({ id, marker: "Green Leaf Website Quote #" + id, customer: { email: account.email }, ...(owner ? { websiteAccount: owner } : {}) })
  });
  await doc(0, "shared-mailbox-new", {party_name: separate.customer, ...web(separate, "shared-mailbox-new")});
  await doc(0, "shared-mailbox-old", {party_name: "ACME", ...web(separate, "shared-mailbox-old")});
  await doc(0, "shared-mailbox-unbound", {party_name: separate.customer, ...web(separate, "shared-mailbox-unbound", null)});
  await doc(0, "web", { ...foreign, ...web(alice, "web"), docstatus: 0, enq_det: "private notes" });
  await doc(0, "bob", { ...direct, ...web(bob, "bob", null) });
  await doc(0, "other", { party_name: "Elsewhere", ...web(other, "other") });
  await doc(0, "role-web", web(role, "role"));
  await doc(0, "moved", web(alice, "moved", { id: alice.email, customer: "Elsewhere", registered }));
  await doc(0, "recreated", web(alice, "recreated", { id: alice.email, customer: "ACME", registered: "old" }));
  await doc(0, "wrong-id", web(alice, "wrong-id", { id: "other", customer: "ACME", registered }));
  await doc(0, "before-registration", { ...web(alice, "early", null), creation: "2012-01-01" });
  await doc(0, "before-utc", { ...web(alice, "early-utc", null), creation: "2025-01-01 11:59:59" });
  await doc(0, "role-email-only", { website_customer_email: role.email });
  await doc(0, "individual", { ...direct, party_name: "Elsewhere" });
  await doc(0, "personal", direct);
  await doc(0, "wrong-party", { ...direct, quotation_to: "Lead" });
  await doc(0, "conflict", { ...web(bob, "conflict"), website_customer_email: alice.email });
  await doc(0, "legacy", { ...direct, enq_det: "Green Leaf Website Quote #old" });
  await doc(0, "damaged", { ...direct, website_customer_email: alice.email, website_payload: "{" });
  await doc(0, "shared", foreign);
  await doc(0, "generic", { contact_person: "Team", contact_email: role.email });
  for (const kind of [1, 2]) {
    const mine = kind === 1 ? "web" : "order";
    const theirs = kind === 1 ? "bob" : "order-bob";
    const label = kind === 1 ? "order" : "invoice";
    await doc(kind, label, {}, [mine]);
    await doc(kind, label + "-bob", foreign, [theirs]);
    await doc(kind, "historical", { ...direct, docstatus: 2 });
    await doc(kind, "individual", { ...direct, customer: "Elsewhere", docstatus: 2 });
    await doc(kind, "draft", { ...direct, docstatus: 0 });
    await doc(kind, "mixed", direct, [mine, theirs]);
    await doc(kind, "incomplete", direct, [mine, null]);
    await doc(kind, "missing", direct, ["unknown"]);
    await doc(kind, "different-company", { ...direct, company: "Other" }, [mine]);
    await doc(kind, "conflicting-contact", foreign, [mine]);
    await doc(kind, "email-only", { contact_email: alice.email });
    await doc(kind, "contact-only", { contact_person: "Alice" });
    await doc(kind, "company-only", {});
    await doc(kind, "primary-contact", foreign);
  }
  await doc(1, "forged", direct, ["web"]);
  await execute("UPDATE `tabSales Order Item` SET quotation_item='bob-0' WHERE parent='forged'");
  await doc(2, "from-draft", direct, ["draft"]);
}

export async function checkOwnership(execute) {
  const pool = getErpPool();
  const original = pool.execute;
  const event = { provider: "windcave", request_id: "request-123", customer_email: alice.email, customer: "ACME", company: "GL", currency: "FJD", amount: 40,
    payable_doctype: "Sales Invoice", payable_name: "invoice", provider_session_id: "private-session" };
  pool.execute = (sql, params) => sql.includes("FROM `tabWebsite Payment Event`") ? [[event]] : execute(sql, params);
  try {
    assert.equal((await getCustomerProfileForAccount(alice)).phone, "");
    assert.equal((await getCustomerProfileForAccount(other)).phone, "Alice-phone");
    assert.equal((await getCustomerProfileForAccount(bob)).phone, "");
    const names = rows => rows.map(r => r.name).sort();
    assert.ok(await getCustomerProfileForAccount(separate));
    assert.deepEqual(names(await getCustomerQuotesForAccount(separate)), ["shared-mailbox-new"]);
    assert.equal(await getAccountQuotationDetail(separate, "shared-mailbox-old"), null);
    assert.deepEqual(await getCustomerOrdersForAccount(separate), []);
    assert.deepEqual(await getCustomerInvoicesForAccount(separate), []);
    for (const [kind, [list, detail, own, colleague]] of [
      [getCustomerQuotesForAccount, getAccountQuotationDetail, ["web"], ["bob"]],
      [getCustomerOrdersForAccount, getAccountOrderDetail, ["order"], ["order-bob"]],
      [getCustomerInvoicesForAccount, getAccountInvoiceDetail, ["invoice"], ["invoice-bob"]]
    ].entries()) {
      assert.deepEqual(names(await list(alice)), own);
      assert.deepEqual(names(await list(bob)), colleague);
      assert.deepEqual(names(await list(other)), kind ? ["individual"] : ["individual", "other"]);
      assert.deepEqual(names(await list(role)), kind ? [] : ["role-web"]);
      assert.deepEqual(await list({ email: alice.email }), []);
      assert.deepEqual(await list({ ...alice, customer: "acme" }), []);
      assert.deepEqual(names([...(await list(alice, 1, 0)), ...(await list(alice, 1, 1))]), own);
      const [all] = await execute(`SELECT name FROM \`tab${tables[kind]}\``);
      for (const { name } of all) {
        for (const [user, allowed] of [[alice, own], [bob, colleague]]) {
          const result = await detail(user, name);
          if (!allowed.includes(name)) assert.equal(result, null, name);
          else {
            assert.equal(result.name, name);
            assert.deepEqual(result.lines.map(line => line.itemCode), [name]);
            assert.doesNotMatch(JSON.stringify(result), /private notes|contactEmail|contactMobile|contactPhone|\.jpg|website_payload/);
          }
        }
      }
    }
    const request = { requestId: "request-123", doctype: "Sales Invoice", name: "invoice" };
    const pay = (user, payload = request) => createPaymentSessionForAccount(user, payload, () => assert.fail("No gateway calls"));
    assert.equal((await pay(bob)).error, "payable_document_not_found");
    assert.equal((await pay(alice, { ...request, name: "mixed" })).error, "payable_document_not_found");
    assert.equal((await pay(alice)).error, "payment_amount_changed");
    assert.equal((await paymentStatusForAccount(alice, request.requestId)).payable, "invoice");
    assert.equal((await paymentStatusForAccount(bob, request.requestId)).error, "payment_not_found");

    await execute("INSERT INTO `tabContact Email` (parent,parenttype,email_id) VALUES ('Bob','Contact',:email)", { email: alice.email });
    assert.deepEqual(await getCustomerQuotesForAccount(alice), []);
    assert.equal((await pay(alice)).error, "payable_document_not_found");
    assert.equal(await getAccountOrderDetail(alice, "historical"), null);
    await execute("DELETE FROM `tabContact Email` WHERE parent='Bob'");
    await execute("DELETE FROM `tabDynamic Link` WHERE parent='Alice' AND link_name='Elsewhere'");
    assert.equal(await getAccountQuotationDetail(other, "individual"), null);
    await execute("UPDATE `tabWebsite Customer Credential` SET enabled=0 WHERE email=:email", { email: alice.email });
    assert.deepEqual(await getCustomerQuotesForAccount(alice), []);
    assert.equal((await pay(alice)).error, "payable_document_not_found");
  } finally {
    pool.execute = original;
  }
}

export async function testOwnershipInMemory() {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  db.function("JSON_UNQUOTE", value => value);
  db.function("TIMESTAMPDIFF", (_unit, start, end) => (Date.parse(end) - Date.parse(start)) / 1000);
  const execute = async (sql, params = {}) => {
    // SQLite already compares text byte-for-byte and spells null-safe equality IS.
    const statement = db.prepare(sql.replace(/\bBINARY /g, "").replaceAll("<=>", "IS").replaceAll("TIMESTAMPDIFF(SECOND,", "TIMESTAMPDIFF('SECOND',"));
    return [statement.all(params)];
  };
  try {
    await seedOwnership(execute);
    await checkOwnership(execute);
    console.log("Personal document lists, direct reads, source chains, profile and payment isolation passed.");
  } finally {
    db.close();
  }
}

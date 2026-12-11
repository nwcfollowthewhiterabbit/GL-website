// Only pass a server-verified session (or the saved payment event on callback).
// Never expand this scope to all Customers found by email.
export function documentIdentity(account) {
  const email = String(account?.email || "").trim().replace(/[A-Z]/g, c => c.toLowerCase());
  const customer = String(account?.customer || "").trim();
  if (!customer || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return { email, customer };
}

const emailMatches = field => `BINARY LOWER(TRIM(${field})) = BINARY :email`;
const blank = field => `COALESCE(TRIM(${field}), '') = ''`;

// Count all matching contacts, including secondary addresses, before deciding
// whether one specific primary address and Customer link can prove ownership.
// A company default can be filled automatically by ERP. It cannot prove intent.
const separateProfile = "BINARY COALESCE(c.website_origin, '') = BINARY CONCAT('web-signup:', credential.name)";

export const identitySql = `WITH matching_contact AS (
  SELECT MIN(ct.name) AS name, COUNT(*) AS matches
  FROM \`tabContact\` ct
  WHERE ${emailMatches("ct.email_id")} OR ${emailMatches("ct.user")}
    OR EXISTS (SELECT 1 FROM \`tabContact Email\` ce
               WHERE ce.parent = ct.name AND ce.parenttype = 'Contact' AND ${emailMatches("ce.email_id")})
), personal AS (
  SELECT c.name AS customer, c.customer_name, c.customer_group, c.territory,
         credential.name AS credential_id, credential.creation AS registered,
         (${separateProfile}) AS separate_profile,
         ct.name AS linked_contact, ct.mobile_no, ct.phone,
         CASE WHEN c.customer_type = 'Individual' THEN ct.name END AS contact
  FROM \`tabCustomer\` c
  JOIN \`tabWebsite Customer Credential\` credential ON credential.enabled = 1
    AND BINARY credential.customer = BINARY c.name AND ${emailMatches("credential.email")}
    AND credential.creation IS NOT NULL
  CROSS JOIN matching_contact mc
  LEFT JOIN \`tabContact\` ct ON NOT (${separateProfile}) AND ct.name = mc.name AND ${emailMatches("ct.email_id")}
    AND (${blank("ct.user")} OR ${emailMatches("ct.user")})
    AND EXISTS (SELECT 1 FROM \`tabDynamic Link\` dl
                WHERE dl.parenttype = 'Contact' AND dl.parent = ct.name AND dl.link_doctype = 'Customer'
                  AND BINARY dl.link_name = BINARY c.name)
  WHERE c.name = :customer AND BINARY c.name = BINARY :customer
    AND (mc.matches <= 1 OR (${separateProfile}))
)`;

const sameContact = alias => `BINARY ${alias}.contact_person = BINARY p.contact`;
const direct = alias => `(${sameContact(alias)} AND ${emailMatches(alias + ".contact_email")})`;
const consistent = alias => `(${blank(alias + ".contact_person")} OR BINARY ${alias}.contact_person = BINARY p.linked_contact)
    AND (${blank(alias + ".contact_email")} OR ${emailMatches(alias + ".contact_email")})`;

// The authenticated website requester overrides the default ERP contact. A
// damaged website record must never fall back to that contact. Free text can
// disqualify a legacy record but cannot grant access. For pre-binding requests
// ERP stores Fiji local time (UTC+12 during this storefront’s lifetime), while
// website credentials use UTC. New requests bind the credential creation value.
const quotes = `, visible_quotes AS (
  SELECT q.* FROM \`tabQuotation\` q JOIN personal p ON q.party_name = p.customer
  WHERE q.quotation_to = 'Customer' AND BINARY q.party_name = BINARY p.customer
    AND (
      (${emailMatches("q.website_customer_email")} AND BINARY q.website_source = BINARY 'greenleaf-storefront'
       AND NOT ${blank("q.website_quote_id")}
       AND CASE WHEN JSON_VALID(q.website_payload) THEN (
         ${emailMatches("JSON_UNQUOTE(JSON_EXTRACT(q.website_payload, '$.customer.email'))")}
         AND BINARY JSON_UNQUOTE(JSON_EXTRACT(q.website_payload, '$.id')) = BINARY q.website_quote_id
         AND (
           (p.separate_profile = 0 AND JSON_EXTRACT(q.website_payload, '$.websiteAccount') IS NULL
            AND TIMESTAMPDIFF(SECOND, p.registered, q.creation) >= 43200
            AND BINARY JSON_UNQUOTE(JSON_EXTRACT(q.website_payload, '$.marker')) = BINARY CONCAT('Green Leaf Website Quote #', q.website_quote_id))
           OR (
             BINARY JSON_UNQUOTE(JSON_EXTRACT(q.website_payload, '$.websiteAccount.id')) = BINARY p.credential_id
             AND BINARY JSON_UNQUOTE(JSON_EXTRACT(q.website_payload, '$.websiteAccount.customer')) = BINARY p.customer
             AND BINARY JSON_UNQUOTE(JSON_EXTRACT(q.website_payload, '$.websiteAccount.registered')) = BINARY CAST(p.registered AS CHAR)
           )
         )
       ) ELSE 0 END)
      OR (${blank("q.website_customer_email")} AND ${blank("q.website_quote_id")}
          AND ${blank("q.website_payload")}
          AND COALESCE(LTRIM(q.enq_det), '') NOT LIKE 'Green Leaf Website Quote #%'
          AND ${direct("q")})
    )
)`;

// An independent document needs its own personal contact. Once any source
// is referenced, EVERY line must resolve to an exact line of a visible parent
// in the same company. Missing links, NULLs and mixed owners fail closed.
function downstream({ table, alias, visible, source, sourceTable, parent, child }) {
  const lines = `l.parent = ${alias}.name AND l.parenttype = '${table}' AND l.parentfield = 'items'`;
  return `, ${visible}_sources AS (
    SELECT l.parent, origin.company, COUNT(DISTINCT l.name) AS owned_lines
    FROM ${source} origin
    JOIN \`tab${sourceTable} Item\` original
      ON original.parent = origin.name AND BINARY original.parent = BINARY origin.name
      AND original.parenttype = '${sourceTable}' AND original.parentfield = 'items'
    JOIN \`tab${table} Item\` l ON l.${parent} = origin.name AND BINARY l.${parent} = BINARY origin.name
      AND l.${child} = original.name AND BINARY l.${child} = BINARY original.name
      AND l.parenttype = '${table}' AND l.parentfield = 'items'
    WHERE NOT ${blank("origin.company")}
    GROUP BY l.parent, origin.company
  ), ${visible} AS (
    SELECT ${alias}.* FROM \`tab${table}\` ${alias} JOIN personal p ON ${alias}.customer = p.customer
    WHERE ${alias}.docstatus IN (1, 2) AND BINARY ${alias}.customer = BINARY p.customer
      AND ${consistent(alias)}
      AND (
        (${direct(alias)} AND NOT EXISTS (
          SELECT 1 FROM \`tab${table} Item\` l WHERE ${lines}
            AND NOT (${blank("l." + parent)} AND ${blank("l." + child)})
        ))
        OR EXISTS (
          SELECT 1 FROM ${visible}_sources proof
          WHERE proof.parent = ${alias}.name AND BINARY proof.parent = BINARY ${alias}.name
            AND BINARY proof.company = BINARY ${alias}.company
            AND proof.owned_lines = (SELECT COUNT(*) FROM \`tab${table} Item\` l
                                     WHERE l.parent = proof.parent AND l.parenttype = '${table}' AND l.parentfield = 'items')
        )
      )
  )`;
}

export const quoteAccessSql = identitySql + quotes;
export const orderAccessSql = quoteAccessSql + downstream({
  table: "Sales Order", alias: "so", visible: "visible_orders",
  source: "visible_quotes", sourceTable: "Quotation", parent: "prevdoc_docname", child: "quotation_item"
});
export const invoiceAccessSql = orderAccessSql + downstream({
  table: "Sales Invoice", alias: "si", visible: "visible_invoices",
  source: "visible_orders", sourceTable: "Sales Order", parent: "sales_order", child: "so_detail"
});

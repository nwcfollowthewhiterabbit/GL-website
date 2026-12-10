// Only inspect explicit destination fields and a complete final country component.
// A town, street, island, telephone prefix or buyer's own country is not evidence
// of where Green Leaf is being asked to deliver. Sales checks the actual location.
const normal = value => typeof value === "string"
  ? value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ").replace(/\.$/, "")
  : "";
const fiji = new Set(["fj", "fji", "fiji", "republic of fiji"]);
const foreignNames = new Set(["usa", "u.s.a", "uk", "u.k", "nz", "australia", "united states of america"]);
const names = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
for (const a of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
  for (const b of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
    const name = normal(names.of(a + b));
    if (name && !fiji.has(name)) foreignNames.add(name);
  }
}

function explicitlyAbroad(location) {
  if (typeof location !== "string") return true;
  const parts = location.split(/[,;\n]/).map(normal).filter(Boolean);
  const last = parts.at(-1) || "";
  const label = last.match(/^(?:delivery |shipping )?country\s*[:=]\s*(.+)$/);
  if (label) return !fiji.has(normal(label[1]));
  // A single place name may also be a local business or island. Ask the buyer
  // to specify the country when two places share a name.
  return parts.length > 1 && foreignNames.has(last);
}

export function deliveryError(payload) {
  const customer = payload?.customer ?? {};
  const explicit = [
    payload?.deliveryCountry, payload?.shippingCountry,
    payload?.deliveryAddress?.country, payload?.shippingAddress?.country,
    customer.deliveryCountry, customer.shippingCountry,
    customer.deliveryAddress?.country, customer.shippingAddress?.country
  ];
  if (explicit.some(value => value !== undefined && !fiji.has(normal(value))) ||
      explicitlyAbroad(customer.location || payload?.deliveryLocation || "")) return "fiji_delivery_required";
  return fiji.has(normal(payload?.deliveryCountry)) ? null : "confirm_fiji_delivery";
}

import { merchant } from "../data/merchant.mjs";
import { legacyBrand } from "../data/legacyContent";
import type { WebsiteCategory } from "../types";
import { PaymentTrustMarks } from "./PaymentTrustMarks";

type SiteFooterProps = {
  departments: WebsiteCategory[];
};

export function SiteFooter({ departments }: SiteFooterProps) {
  return (
    <footer className="footer">
      <div className="shell footer-layout">
        <div>
          <strong>Green Leaf Pacific</strong>
          <p>Hospitality supplies, furniture, equipment and service support for Fiji operations.</p>
          <p>{merchant.shortName}</p>
        </div>
        <div>
          <span>Departments</span>
          {departments.map((category) => (
            <a href={`/catalog/${category.id}#catalog`} key={category.id}>
              {category.label}
            </a>
          ))}
        </div>
        <div>
          <span>Information</span>
          <a href="/catalog#ideas">Browse for ideas</a>
          <a href="/about-us">About Us</a>
          <a href="/how-we-operate">How We Operate</a>
          <a href="/account">Account</a>
        </div>
        <div>
          <span>Policies</span>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href="/shipping">Shipping</a>
          <a href="/returns">Returns</a>
          <a href="/payment-security">Payment security</a>
        </div>
        <div>
          <span>Contact</span>
          <p>{legacyBrand.address}</p>
          <a href={`mailto:${legacyBrand.email}`}>{legacyBrand.email}</a>
          <a href={`tel:${legacyBrand.phone.replace(/\s+/g, "")}`}>{legacyBrand.phone}</a>
        </div>
      </div>
      <div className="shell footer-bottom">
        <span>Registered seller: {merchant.registeredName} · Company No. {merchant.companyNumber} · TIN {merchant.tin}</span>
      </div>
      <div className="shell footer-payment">
        <PaymentTrustMarks compact />
      </div>
    </footer>
  );
}

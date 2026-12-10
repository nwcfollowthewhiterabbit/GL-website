import { ArrowRight, CheckCircle2, Mail, MapPin, Phone, ShieldCheck, Wrench } from "lucide-react";
import { legacyBrand } from "../data/legacyContent";

type ServiceContactSectionProps = {
  onOpenQuote: () => void;
};

export function ServiceContactSection({ onOpenQuote }: ServiceContactSectionProps) {
  return (
    <>
      <section className="shell section service-section" id="service" tabIndex={-1}>
        <div className="section-heading">
          <div>
            <h2>Service after the order.</h2>
            <p>Green Leaf supports the operational side of hospitality supply, not only online product browsing.</p>
          </div>
        </div>
        <div className="service-grid">
          <article className="contact-card">
            <span className="service-icon">
              <ShieldCheck size={20} />
            </span>
            <h3>Warranty support</h3>
            <p>Service, spare parts and warranty support remain part of the buying process for equipment and fitouts.</p>
            <div className="contact-strip">
              <CheckCircle2 size={18} /> Best warranty on the market
            </div>
          </article>
          <article className="contact-card">
            <span className="service-icon">
              <Wrench size={20} />
            </span>
            <h3>Trade procurement</h3>
            <p>Build a quote basket from the catalog. Sales confirms pricing, availability and delivery for every quotation, including in-stock and special-order items.</p>
            <div className="contact-strip">
              <CheckCircle2 size={18} /> Quotation support from Green Leaf sales
            </div>
          </article>
          <article className="contact-card" id="contact" tabIndex={-1}>
            <span className="service-icon">
              <MapPin size={20} />
            </span>
            <h3>Showroom and contact</h3>
            <p>{legacyBrand.legalName}, {legacyBrand.address}</p>
            <div className="contact-strip">
              <Phone size={18} /> {legacyBrand.phone}
              <Mail size={18} /> {legacyBrand.email}
            </div>
          </article>
        </div>
      </section>

      <section className="shell section location-section" aria-label="Green Leaf location">
        <div className="location-panel">
          <div className="location-panel__copy">
            <span className="legacy-panel__label">
              <MapPin size={18} /> Location
            </span>
            <h2>Visit Green Leaf in Nadi.</h2>
            <p>{legacyBrand.address}</p>
            <div className="location-panel__actions">
              <a className="primary-button" href={legacyBrand.mapLink} target="_blank" rel="noreferrer">
                Open directions <ArrowRight size={18} />
              </a>
              <a className="secondary-button" href={`tel:${legacyBrand.phone.replace(/[^+\d]/g, "")}`}>
                <Phone size={18} /> Call showroom
              </a>
            </div>
          </div>
          <div className="location-map">
            <iframe
              title="Green Leaf Ltd location map"
              src={legacyBrand.mapEmbed}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
            />
          </div>
        </div>
      </section>

      <section className="final-cta">
        <div className="shell final-cta__inner">
          <div>
            <span>Ready to source hospitality supplies?</span>
            <h2>Choose products and quantities for your quote basket.</h2>
          </div>
          <button className="primary-button" onClick={onOpenQuote}>
            Open order basket <ArrowRight size={18} />
          </button>
        </div>
      </section>
    </>
  );
}

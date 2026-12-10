import { ArrowRight, FileText, LockKeyhole, Mail, PackageCheck, RotateCcw, ShieldCheck } from "lucide-react";
import { merchant } from "../data/merchant.mjs";
import type { PolicySlug } from "../lib/routes";
import { PaymentTrustMarks } from "./PaymentTrustMarks";

type PolicySection = {
  title: string;
  paragraphs?: string[];
  items?: string[];
};

type PolicyContent = {
  eyebrow: string;
  title: string;
  intro: string;
  icon: typeof ShieldCheck;
  sections: PolicySection[];
};

export const policyContent: Record<PolicySlug, PolicyContent> = {
  privacy: {
    eyebrow: "Customer information",
    title: "Privacy policy",
    intro: `How ${merchant.registeredName} handles information used for enquiries, quotations and accounts on the ${merchant.brand} website.`,
    icon: ShieldCheck,
    sections: [
      {
        title: "Information we collect",
        items: [
          "Business and contact details, including name, company, email, telephone number and delivery location.",
          "Products, quantities, delivery instructions and correspondence connected with a quotation, order, payment or refund.",
          "Technical information needed to operate and protect the website, including request logs and security events."
        ]
      },
      {
        title: "How information is used",
        items: [
          "To prepare quotations, confirm availability, arrange orders and delivery, and provide after-sales support.",
          "To maintain customer, quotation, order and invoice records in Green Leaf's business systems.",
          "To secure the website, investigate errors and meet legal, accounting and compliance obligations."
        ]
      },
      {
        title: "Where we store and share information",
        paragraphs: [
          "We store account and contact details, quotations and order records electronically in our website and business systems. We store website passwords as hashes. Our hosting and email providers help us run these services and send account messages.",
          "Your browser saves your basket on this device and uses a session cookie when you sign in. Sign out after using a shared device. Never include card details in a request. The website has no card entry form.",
          "When arranging delivery, Green Leaf may share the contact and delivery information needed to fulfil your order.",
          "Online payments are currently unavailable. When this service opens, starting a payment will send the amount, currency, payment reference and your contact email to Windcave. You will enter card details on Windcave’s own page. We will keep the payment reference, amount and result with our records to reconcile your invoice."
        ]
      },
      {
        title: "Access and enquiries",
        paragraphs: [
          "Contact buy@greenleafpacific.com to ask about personal information associated with your business account or request a correction. Records are kept only for as long as reasonably required for service, security, legal, tax and accounting purposes. Marketing messages will require a separate opt-in."
        ]
      }
    ]
  },
  terms: {
    eyebrow: "Trading information",
    title: "Website terms and conditions",
    intro: `These terms apply to quotation requests and purchases through ${merchant.brand} in Fiji. The registered seller is ${merchant.registeredName} (${merchant.shortName}), company number ${merchant.companyNumber}, TIN ${merchant.tin}.`,
    icon: FileText,
    sections: [
      {
        title: "Pricing and availability",
        items: [
          "We cannot give a final total in the basket. Prices, availability and delivery depend on the items, quantities and destination. We quote in Fiji dollars (FJD).",
          "For each item we multiply the price per selling unit by the number of units. We add the lines, deduct any agreed discounts and include applicable delivery, handling, installation or other agreed charges and VAT. Tax already included in a price is counted only once.",
          "Sales confirms the total and delivery terms in your quotation before you decide whether to order. Ask for an updated quotation if the quantities or destination change."
        ]
      },
      {
        title: "Requesting a quotation",
        items: [
          "Sign in to submit your basket to Green Leaf sales. You can follow the request in your customer account.",
          "Sales checks the quantities and availability of every item before confirming your quotation.",
          "For special-order items, sales will also confirm lead times and any applicable deposit with you."
        ]
      },
      {
        title: "Orders and fulfilment",
        paragraphs: [
          "Sending a quotation request does not reserve stock or place an order. Green Leaf sales agrees the order, payment and delivery arrangements with you directly. If Green Leaf cannot fulfil an accepted paid order, the customer will be offered an appropriate alternative or refund."
        ]
      },
      {
        title: "Website use",
        paragraphs: [
          "Do not attempt to interfere with the website, access another customer's information or use automated requests in a way that disrupts service. Product images and descriptions may be updated as supplier information changes."
        ]
      }
    ]
  },
  shipping: {
    eyebrow: "Order fulfilment",
    title: "Shipping and delivery policy",
    intro: "Delivery terms depend on order value, destination, stock status and product category.",
    icon: PackageCheck,
    sections: [
      {
        title: "Delivery charges",
        items: [
          "Orders over FJD 200 receive free delivery within Viti Levu or to the applicable shipper's yard for onward outer-island transport.",
          "For orders of FJD 200 or less, sales confirms the delivery charge with the customer in the quotation.",
          "Sales confirms VAT, installation, removal and any other applicable charges with the customer before payment."
        ]
      },
      {
        title: "Timing and availability",
        items: [
          "In-stock products are normally delivered within 72 hours after order acceptance.",
          "Special-order, imported, large equipment and furniture items normally require approximately two months and may take up to six months.",
          "A more specific lead time may be displayed or confirmed for the relevant product category."
        ]
      },
      {
        title: "Availability and outer islands",
        items: [
          "Customers must provide an accessible delivery location, telephone number and authorised contact.",
          "If an item becomes unavailable, Green Leaf sales will contact the customer within two days.",
          "For outer islands, Green Leaf delivers to the agreed shipper's yard; onward arrangements are confirmed before payment."
        ]
      },
      {
        title: "Unable to fulfil",
        paragraphs: [
          "If Green Leaf cannot fulfil an order after payment, Green Leaf will contact the customer and arrange a refund."
        ]
      },
      {
        title: "Delivery outside Fiji",
        paragraphs: [
          "This website does not arrange exports automatically. Contact sales before ordering for an overseas destination. Export and import restrictions, permits, customs charges and delays can depend on the goods and destination. Obtain written confirmation of availability, restrictions, costs and arrangements before you agree to an overseas shipment."
        ]
      }
    ]
  },
  returns: {
    eyebrow: "After-sales support",
    title: "Returns, refunds and cancellations",
    intro: "These terms cover goods ordered from Green Leaf. Return requests must be made within 14 days and are subject to product condition, exclusions and approval. For changes to a quotation request, contact sales with its reference.",
    icon: RotateCcw,
    sections: [
      {
        title: "Changing a request or cancelling an order",
        paragraphs: [
          "You can withdraw or change a quotation request by contacting sales with its reference. Sending a request does not commit you to buy.",
          "For an order you have already accepted, email buy@greenleafpacific.com or call +679 670 2222 as soon as possible. Give your order number, the items and quantities affected and a way to reach you. Do not send card details.",
          "Sales will check the order and dispatch status and confirm whether cancellation is possible, any applicable charges and the refund arrangements. Wait for confirmation before treating the order as cancelled. If goods have already shipped, follow the returns process below."
        ]
      },
      {
        title: "Eligible returns",
        items: [
          "Change-of-mind returns may be accepted within 14 days with a 20% restocking fee.",
          "Dispatched goods may be returned when approved, subject to the 20% restocking fee.",
          "Installed equipment may be returned when approved, subject to the 20% restocking fee and an equipment removal charge."
        ]
      },
      {
        title: "Incorrect, damaged or faulty goods",
        paragraphs: [
          "Inspect goods on delivery and contact Green Leaf promptly with the order reference, affected item and quantity, a clear description of the issue, photographs or video where relevant, and the preferred contact details. Keep the goods and packaging available for inspection and do not return them without instructions."
        ]
      },
      {
        title: "Approved returns and refunds",
        paragraphs: [
          "Approved refunds are normally processed within seven days after the goods, fees and transaction are verified. Partial refunds are used where an approved restocking or equipment removal fee is deducted. Green Leaf will confirm the approved refund method with the customer."
        ]
      },
      {
        title: "Exclusions",
        paragraphs: [
          "Opened consumables, custom or made-to-order goods, special-order products and furniture cannot be returned unless faulty or otherwise required by applicable law. The customer pays return transport unless Green Leaf agrees to collect the goods. Returns and refunds require approval by the General Manager or Director of Sales."
        ]
      }
    ]
  },
  "payment-security": {
    eyebrow: "Quotations and payments",
    title: "Payment and security information",
    intro: "Green Leaf sales confirms prices, quantities and delivery for each quotation request.",
    icon: LockKeyhole,
    sections: [
      {
        title: "After you send a request",
        paragraphs: [
          "Your account shows the quotation reference and status. Sales confirms the total in Fiji dollars (FJD), including applicable taxes and charges. Contact sales with the reference to agree on the order and payment arrangements."
        ]
      },
      {
        title: "Planned card payments are not available yet",
        paragraphs: [
          "Green Leaf plans to offer online card payments in Fiji dollars (FJD) through Windcave. You cannot pay by card on this site today.",
          "Once available, you will be able to review the amount due on an eligible invoice in your account before continuing to a separate Windcave page over an encrypted HTTPS connection. You will enter your card number, expiry date and security code there. Your bank may ask you to verify the payment using 3-D Secure.",
          "Windcave will handle the card details. Green Leaf will use the payment reference, amount and result to match the payment to your account without collecting your full card number or security code. If the result is unclear, check your account or contact sales before trying again."
        ]
      },
      {
        title: "Protect your payment details",
        paragraphs: [
          "Keep card numbers, verification codes and banking passwords out of quotation notes and email. If you receive unexpected payment instructions, call the showroom on +679 670 2222 to check them before paying."
        ]
      }
    ]
  }
};

export function PolicyPage({ policy }: { policy: PolicySlug }) {
  const content = policyContent[policy];
  const Icon = content.icon;

  return (
    <section className="policy-page">
      <div className="shell policy-page__inner">
        <header className="policy-page__header">
          <span><Icon size={18} /> {content.eyebrow}</span>
          <h1>{content.title}</h1>
          <p>{content.intro}</p>
        </header>
        <div className="policy-page__layout">
          <nav className="policy-page__nav" aria-label="Policy pages">
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
            <a href="/shipping">Shipping</a>
            <a href="/returns">Returns</a>
            <a href="/payment-security">Payment security</a>
          </nav>
          <div className="policy-page__content">
            {policy === "payment-security" ? <PaymentTrustMarks /> : null}
            {content.sections.map((section) => (
              <section key={section.title}>
                <h2>{section.title}</h2>
                {section.paragraphs?.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
                {section.items ? (
                  <ul>
                    {section.items.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                ) : null}
              </section>
            ))}
            {policy === "payment-security" && (
              <p><a href="https://sec.windcave.com/pxmi3/privacy-policy">Read the Windcave privacy policy</a></p>
            )}
          </div>
        </div>
        <footer className="policy-page__contact">
          <div>
            <strong>Need clarification before ordering?</strong>
            <span>{merchant.registeredName} · Company No. {merchant.companyNumber} · TIN {merchant.tin}</span>
            <span>{merchant.address}</span>
            <span><a href={`tel:${merchant.phone.replace(/ /g, "")}`}>{merchant.phone}</a> · <a href={`mailto:${merchant.email}`}>{merchant.email}</a></span>
          </div>
          <a className="primary-button" href={`mailto:${merchant.email}`}>
            <Mail size={18} /> Contact sales <ArrowRight size={18} />
          </a>
        </footer>
      </div>
    </section>
  );
}

export function NotFoundPage() {
  return (
    <section className="policy-page">
      <div className="shell policy-page__inner policy-page__not-found">
        <span>Page not found</span>
        <h1>The requested page is not available.</h1>
        <a className="primary-button" href="/catalog">Return to catalog <ArrowRight size={18} /></a>
      </div>
    </section>
  );
}

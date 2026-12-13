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
          "Business and contact details, including name, company, email, telephone number and delivery location. We keep a note of your decision and link the sales call to your quotation.",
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
          "Your browser saves your cart on this device and uses a session cookie when you sign in. Sign out after using a shared device. Never include card details in a request. The website has no card entry form.",
          "When arranging delivery, Green Leaf may share the contact and delivery information needed to fulfil your order.",
          "Online payments are currently unavailable. When this service opens, starting a payment will send the amount, currency, payment reference and your contact email to Windcave. You will enter card details on Windcave’s own page. We will keep the payment reference, amount and result with our records to reconcile your invoice."
        ]
      },
      {
        title: "Advertising measurement",
        paragraphs: [
          "We use Google Ads on public storefront pages to measure clicks on our telephone links and confirmed quotation requests. Google may use cookies and online identifiers to attribute these actions to an ad. Each quotation event identifies the request with a random code. Your name, contact details and quotation contents are excluded from the event.",
          "The Meta Pixel measures public page visits, product views, additions to the cart and confirmed quote requests. Meta may use cookies, page addresses and device identifiers to measure advertising. Product events include the product code. For a confirmed request we send a random code, without the form contents or prices. We do not load the pixel on account or payment return pages, or when the browser signals Global Privacy Control or Do Not Track.",
          "Choosing WhatsApp opens a chat with our sales team. On a product page the draft includes the product name and SKU. You can edit it before sending. WhatsApp handles the chat under its own privacy policy."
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
          "We cannot give a final total in the cart. Prices, availability and delivery depend on the items, quantities and destination. We quote in Fiji dollars (FJD).",
          "For each item we multiply the price per selling unit by the number of units. We add the lines, deduct any agreed discounts and include applicable delivery, handling, installation or other agreed charges and VAT. Tax already included in a price is counted only once.",
          "Sales confirms the total and delivery terms in your quotation before you decide whether to order. Ask for an updated quotation if the quantities or destination change."
        ]
      },
      {
        title: "Requesting a quotation",
        items: [
          "Sign in to submit your cart to Green Leaf sales. You can follow the request in your customer account.",
          "A sales manager will call you to check quantities, availability and delivery or collection in Fiji. You can accept the quotation by phone. Your verbal agreement is enough. We record your decision against the quotation.",
          "For special-order items, sales will also confirm lead times and any applicable deposit with you."
        ]
      },
      {
        title: "Orders and fulfilment",
        paragraphs: [
          "Sending a quotation request does not reserve stock or place an order. Before you commit, sales confirms the total in FJD and how to pay. Once you accept, our order team confirms the order with you. Your assigned sales manager confirms the delivery date. Our team authorises dispatch separately.",
          "For cash customers, payment is due immediately. We hold available stock after we receive payment. For customers with approved trade account terms, we hold available stock when we confirm the order. A website login alone does not give you trade account terms.",
          "If we cannot supply an item you have paid for, we will refund the amount due unless you choose an alternative."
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
    intro: "We deliver within Fiji only. We do not accept requests for delivery outside Fiji. Your assigned sales manager will confirm the delivery date with you.",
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
          "For in-stock products, our usual delivery estimate is within 72 hours after order acceptance. Your sales manager confirms the date for your order.",
          "Special-order, imported, large equipment and furniture items normally require approximately two months and may take up to six months.",
          "A more specific lead time may be displayed or confirmed for the relevant product category."
        ]
      },
      {
        title: "Availability and outer islands",
        items: [
          "Customers must provide an accessible delivery location, telephone number and authorised contact.",
          "If an item becomes unavailable, Green Leaf sales will contact the customer within two days.",
          "For outer islands in Fiji, Green Leaf delivers to the agreed shipper’s yard. We confirm onward arrangements and any costs before payment."
        ]
      },
      {
        title: "Unable to fulfil",
        paragraphs: [
          "If Green Leaf cannot fulfil an order after payment, Green Leaf will contact the customer and arrange a refund."
        ]
      },
      {
        title: "Where we can deliver",
        paragraphs: [
          "You can request a quote from abroad for delivery to a recipient in Fiji. Enter the Fiji delivery location and a phone number where we can reach you. To collect in Fiji, enter “collection” instead and agree the details with sales. We do not ship overseas or arrange exports."
        ]
      }
    ]
  },
  returns: {
    eyebrow: "After-sales support",
    title: "Returns, refunds and cancellations",
    intro: "To change a request or report a problem, email buy@greenleafpacific.com or call +679 670 2222. Tell us your reference if you have it, which items and quantities are affected, and how to reach you.",
    icon: RotateCcw,
    sections: [
      {
        title: "Incorrect, damaged or faulty goods",
        paragraphs: [
          "If an item is faulty, damaged, different from its description or the wrong item, contact us as soon as you can. Tell us what happened and what outcome you would prefer. Send photos if you have them. You can seek a remedy without photos or the original packaging.",
          "We will arrange any inspection or return with you. For a confirmed problem with the goods we supplied, we cover reasonable, necessary return costs. Remedies may include repair, replacement or a refund, depending on the circumstances and your rights under Fiji law.",
          "Your rights cover sale and clearance items. Our terms do not limit those rights. The voluntary return deadline, exclusions, approval process and fees below do not apply when something is wrong with your goods."
        ]
      },
      {
        title: "If you change your mind",
        items: [
          "For ordinary stock, contact us within 14 calendar days of delivery or collection to request a return. Goods should be unused, complete and in a condition suitable for resale.",
          "We exclude opened consumables, furniture, custom or made-to-order goods and special orders from voluntary returns. If you have already arranged different terms with us, those terms still apply.",
          "Please wait for the General Manager or Director of Sales to approve a voluntary return and confirm where to send the goods. You pay return freight unless we agree otherwise.",
          "A 20% restocking fee applies only to a voluntary return where we disclosed that fee before you ordered. We calculate it on the price you paid for the items you return. For installed equipment, ask us before arranging removal. If we accept the return, we will agree any removal cost with you first.",
          "Before you proceed, we will confirm any deductions and how much you will get back."
        ]
      },
      {
        title: "Changing a request or cancelling an order",
        paragraphs: [
          "You can change or withdraw a quotation request by contacting sales. Sending a request does not commit you to buy.",
          "For an accepted order, contact us promptly. Sales will check whether cancellation is possible, explain any applicable charges and confirm the refund arrangements. Wait for confirmation. If goods have shipped, tell us whether you changed your mind or there is a problem with the goods."
        ]
      },
      {
        title: "How refunds work",
        paragraphs: [
          "We confirm the amount and refund method with you. For partial refunds, we explain which items are covered and any agreed deductions. We return funds to the original payment method where possible. Otherwise we agree a secure alternative with you. You do not have to accept store credit instead of a refund you are entitled to.",
          "We normally initiate a refund within seven calendar days after checking the transaction, the goods where relevant and any agreed deductions. We act sooner if the law requires it. Your bank or payment provider may take additional time to credit the funds."
        ]
      }
    ]
  },
  "payment-security": {
    eyebrow: "Quotations and payments",
    title: "Payment and security information",
    intro: "No online payment is taken. Sending a quotation request is free. Pay in Fiji dollars (FJD) using the arrangements on your confirmed quotation or invoice.",
    icon: LockKeyhole,
    sections: [
      {
        title: "Before you pay",
        items: [
          "Check the quotation reference in your account. Before you agree to buy, sales confirms the items, quantities and total, including applicable VAT, delivery and any other charges.",
          "We agree the payment method, any deposit, the balance and due dates with you before you order. You may accept the quotation by phone.",
          "Cash customers pay immediately. We hold available stock once we receive payment.",
          "If Green Leaf has approved trade account terms for you, pay on those terms. We hold available stock when we confirm your order. Registering on this website does not open a trade account.",
          "Check the amount due and quote your reference when paying. If anything differs from what you agreed, call us first. Keep your payment confirmation."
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
          "Never give us card details, verification codes or banking passwords by phone, email, chat or quotation notes. If payment instructions change or look unfamiliar, call the showroom on +679 670 2222 before paying."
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
              <>
                <p>Need a refund? Contact sales with your reference and <a href="/returns">check return costs and refund times</a>.</p>
                <p><a href="https://sec.windcave.com/pxmi3/privacy-policy">Read the Windcave privacy policy</a></p>
              </>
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

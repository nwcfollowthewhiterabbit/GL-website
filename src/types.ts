export type WoodSelection = { id: string; choices: Record<string, string[]> };

export type WoodProduct = {
  id: string;
  sku: string;
  legacySku: string;
  cardImage?: string;
  name: string;
  category: string;
  image: string;
  uom: string;
};

export type WoodDetail = WoodProduct & {
  images: string[];
  description: string;
  specifications: Array<{ label: string; value: string }>;
  options: Array<{
    label: string;
    required: boolean;
    multiple: boolean;
    values: Array<{ value: string; image: string }>;
  }>;
};

export type CatalogProduct = {
  homePreview?: string;
  wood?: WoodSelection;
  sku: string;
  name: string;
  brand?: string;
  category: string;
  stockDisplay?: string;
  status?: string;
  availability?: string;
  quantity?: number;
  uom?: string;
  sellingUnitCount?: number;
  packingUnit?: number;
  image?: string | null;
  description?: string;
};

export type CatalogSuggestion = {
  id: string;
  type: "product" | "item_group" | "department" | "wood";
  woodPath?: string;
  label: string;
  detail?: string;
  sku?: string;
  uom?: string;
  category?: string;
  departmentId?: string;
  image?: string | null;
};

export type QuoteLine = CatalogProduct & {
  unitConfirmed?: boolean;
  qty: number;
};

export type ItemGroup = {
  name: string;
  parent: string | null;
  isGroup: boolean;
  itemCount: number;
  showOnStorefront?: boolean;
  sortOrder?: number;
  stockDisplay?: string;
  showProductsWithoutImages?: boolean;
  categoryNote?: string;
};

export type WebsiteCategory = {
  id: string;
  label: string;
  description: string;
  itemGroups: string[];
  featured?: boolean;
};

export type WebsiteBanner = {
  id: string;
  label: string;
  title: string;
  copy: string;
  image: string;
  mobileImage?: string;
  href: string;
  openInNewTab?: boolean;
};

export type WebsiteCatalogDownload = {
  id: string;
  category: string;
  brand: string;
  title: string;
  description: string;
  fileUrl: string;
  isPdf: boolean;
  coverImage?: string;
  sourceLabel: string;
};

export type WebsiteManufacturer = {
  id: string;
  name: string;
  logo: string;
  url?: string;
};

export type CustomerCornerSettings = {
  enabled: boolean;
  loginEnabled: boolean;
  showQuoteHistory: boolean;
  showPurchaseHistory: boolean;
  title: string;
  introCopy: string;
  salesEmail: string;
  salesPhone: string;
  paymentNote: string;
};

export type StorefrontContentSources = {
  departments: string;
  banners: string;
  catalogs: string;
  manufacturers: string;
  customerCorner: string;
};

export type CatalogDiagnostics = {
  storefrontRules?: StorefrontRules;
  totals: {
    total_items: number;
    enabled_items: string | number;
    without_image: string | number;
    weak_group: string | number;
    without_selling_price: string | number;
    publication_ready?: string | number;
    incomplete_description?: string | number;
  };
  topGroups: Array<{ item_group: string; item_count: number }>;
};

export type StorefrontRules = {
  excludedGroups: string[];
  includedWarehouses?: string[];
  excludedWarehouses: string[];
};

export type CatalogFacets = {
  itemGroups: ItemGroup[];
  rules: StorefrontRules;
  topGroups: Array<{ item_group: string; item_count: number }>;
};

export type RecentQuote = {
  name: string;
  owner?: string;
  customer: string;
  transactionDate?: string;
  validTill?: string;
  currency?: string | null;
  grandTotal?: number | null;
  status: string;
  orderType?: string;
  creation?: string;
  marker?: string;
};

export type CustomerOrder = {
  name: string;
  customer: string;
  transactionDate?: string;
  deliveryDate?: string;
  currency: string | null;
  grandTotal: number | null;
  status: string;
  perDelivered?: number;
  perBilled?: number;
  creation?: string;
};

export type CustomerInvoice = {
  name: string;
  customer: string;
  postingDate?: string;
  dueDate?: string;
  currency: string | null;
  grandTotal: number | null;
  outstandingCurrency: string | null;
  outstandingAmount: number | null;
  status: string;
  creation?: string;
};

export type AccountDocumentLine = {
  itemCode: string;
  itemName: string;
  description?: string;
  qty: number;
  uom?: string;
  rate?: number | null;
  amount?: number | null;
  image?: string | null;
  deliveryDate?: string;
  deliveredQty?: number;
  billedAmount?: number;
};

export type AccountQuoteDetail = RecentQuote & {
  type: "quote";
  validTill?: string;
  contactEmail?: string;
  contactMobile?: string;
  notes?: string;
  terms?: string;
  lines: AccountDocumentLine[];
};

export type AccountOrderDetail = CustomerOrder & {
  type: "order";
  billingStatus?: string;
  deliveryStatus?: string;
  contactEmail?: string;
  contactPhone?: string;
  poNo?: string;
  poDate?: string;
  terms?: string;
  lines: AccountDocumentLine[];
};

export type AccountInvoiceDetail = CustomerInvoice & {
  type: "invoice";
  contactEmail?: string;
  contactMobile?: string;
  poNo?: string;
  poDate?: string;
  terms?: string;
  lines: AccountDocumentLine[];
};

export type AccountDocumentDetail = AccountQuoteDetail | AccountOrderDetail | AccountInvoiceDetail;

export type CustomerProfile = {
  name: string;
  customerName: string;
  email: string;
  phone: string;
  group: string;
  territory: string;
};

export type AccountSession = {
  email: string;
  profile: CustomerProfile | null;
  quotes: RecentQuote[];
  orders: CustomerOrder[];
  invoices: CustomerInvoice[];
};

export type AccountLoginResponse = {
  ok: boolean;
  email?: string;
  expiresAt?: string;
  error?: string;
};

export type CatalogReference = { sku: string; name: string };

export type CatalogProductsResponse = {
  reference?: CatalogReference;
  page: number;
  pageSize: number;
  total: number;
  categoryRule?: ItemGroup;
  products: CatalogProduct[];
};

export type QuoteRequestPayload = {
  deliveryCountry: "FJ";
  id?: string;
  customer: {
    company?: string;
    contact?: string;
    email?: string;
    phone?: string;
    location?: string;
  };
  lines: Array<{ sku: string; uom?: string; qty: number; wood?: WoodSelection }>;
  notes?: string;
};

export type QuoteRequestResponse = {
  mode?: string;
  id?: string;
  nextAction?: string;
  error?: string;
  quotation?: string | {
    name: string;
    owner?: string;
    customer?: string;
  };
  validLines?: Array<{
    item_code: string;
    qty: number;
    uom?: string;
    availableQuantity?: number;
    fulfillmentStatus?: "in_stock" | "low_stock" | "special_order";
  }>;
  missing?: Array<{ sku: string; qty?: number; reason?: string; packingUnit?: number }>;
  fulfillment?: {
    mode: "in_stock" | "low_stock" | "special_order";
    requiresSalesConfirmation: boolean;
    onlinePaymentEnabled: false;
  };
};

export type QuoteResult = {
  name: string;
  id?: string;
  missingCount: number;
  missingSkus?: string[];
  validLineCount?: number;
  customerEmail?: string;
  reused?: boolean;
  dryRun?: boolean;
  fulfillmentMode?: "in_stock" | "low_stock" | "special_order";
  requiresSalesConfirmation?: boolean;
};

export type AccountConfig = {
  loginEnabled: boolean;
  registrationEnabled: boolean;
  passwordResetEnabled: boolean;
};

export type AccountActionResult = {
  ok: boolean;
  email?: string;
  message?: string;
  error?: string;
};

export type AccountHistoryKind = "quotes" | "orders" | "invoices";
export type AccountAuthMode = "login" | "register" | "reset" | "register-complete" | "reset-complete";

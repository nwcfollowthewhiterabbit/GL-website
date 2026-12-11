import { useEffect, useState } from "react";
import { websiteCatalogDownloads } from "../data/catalogDownloadsSeed.mjs";
import { heroBanners } from "../data/heroBannersSeed.mjs";
import { websiteManufacturers } from "../data/manufacturersSeed.mjs";
import { websiteCategories } from "../data/websiteCategories";
import {
  fetchCustomerCornerSettingsResource,
  fetchFeaturedCatalogProducts,
  fetchHomeFeaturedProducts,
  fetchWebsiteBannersResource,
  fetchWebsiteCatalogsResource,
  fetchWebsiteDepartmentsResource,
  fetchWebsiteManufacturersResource
} from "../lib/api";
import type {
  CatalogProduct,
  CustomerCornerSettings,
  StorefrontContentSources,
  WebsiteBanner,
  WebsiteCatalogDownload,
  WebsiteCategory,
  WebsiteManufacturer
} from "../types";

const fallbackCustomerCornerSettings: CustomerCornerSettings = {
  enabled: true,
  loginEnabled: false,
  showQuoteHistory: true,
  showPurchaseHistory: true,
  title: "Customer account for trade buyers.",
  introCopy: "Sign in with your Green Leaf customer credentials to view quotations, orders, invoices and current statuses.",
  salesEmail: "buy@greenleafpacific.com",
  salesPhone: "+679 670 2222",
  paymentNote: "Request a quote online. Payment arrangements are agreed directly with Green Leaf sales."
};

const initialSources: StorefrontContentSources = {
  departments: "loading",
  banners: "loading",
  catalogs: "loading",
  manufacturers: "loading",
  customerCorner: "loading"
};

export function useStorefrontContent(catalogVisible: boolean, home: boolean) {
  const [departments, setDepartments] = useState<WebsiteCategory[]>(websiteCategories);
  const [banners, setBanners] = useState<WebsiteBanner[]>(heroBanners as WebsiteBanner[]);
  const [catalogs, setCatalogs] = useState<WebsiteCatalogDownload[]>(
    websiteCatalogDownloads as WebsiteCatalogDownload[]
  );
  const [manufacturers, setManufacturers] = useState<WebsiteManufacturer[]>(
    websiteManufacturers as WebsiteManufacturer[]
  );
  const [customerCorner, setCustomerCorner] = useState<CustomerCornerSettings>(fallbackCustomerCornerSettings);
  const [featured, setFeatured] = useState<{ source: string; products: CatalogProduct[] } | null>(null);
  const [featuredStatus, setFeaturedStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [featuredAttempt, setFeaturedAttempt] = useState(0);
  const [sources, setSources] = useState<StorefrontContentSources>(initialSources);

  useEffect(() => {
    let ignore = false;

    fetchCustomerCornerSettingsResource().then(({ settings, source }) => {
      if (ignore) return;
      if (settings) setCustomerCorner(settings);
      setSources((current) => ({ ...current, customerCorner: settings ? source : "local_static_customer_corner" }));
    }).catch(() => {
      if (!ignore) setSources((current) => ({ ...current, customerCorner: "local_static_customer_corner" }));
    });

    Promise.allSettled([
      fetchWebsiteDepartmentsResource(),
      fetchWebsiteBannersResource(),
      fetchWebsiteCatalogsResource(),
      fetchWebsiteManufacturersResource()
    ]).then(([departmentResult, bannerResult, catalogResult, manufacturerResult]) => {
      if (ignore) return;

      const nextSources = { ...initialSources };
      if (departmentResult.status === "fulfilled") {
        const valid = departmentResult.value.departments.filter((department) => department.itemGroups.length);
        if (valid.length) setDepartments(valid);
        nextSources.departments = valid.length ? departmentResult.value.source : "local_static_departments";
      } else {
        nextSources.departments = "local_static_departments";
      }

      if (bannerResult.status === "fulfilled") {
        const valid = bannerResult.value.banners.filter((banner) => banner.image && banner.title);
        if (valid.length) setBanners(valid);
        nextSources.banners = valid.length ? bannerResult.value.source : "local_static_banners";
      } else {
        nextSources.banners = "local_static_banners";
      }

      if (catalogResult.status === "fulfilled") {
        const valid = catalogResult.value.catalogs.filter((catalog) => catalog.fileUrl && catalog.title);
        if (valid.length) setCatalogs(valid);
        nextSources.catalogs = valid.length ? catalogResult.value.source : "local_static_catalogs";
      } else {
        nextSources.catalogs = "local_static_catalogs";
      }

      if (manufacturerResult.status === "fulfilled") {
        const valid = manufacturerResult.value.manufacturers.filter((manufacturer) => manufacturer.logo && manufacturer.name);
        if (valid.length) setManufacturers(valid);
        nextSources.manufacturers = valid.length ? manufacturerResult.value.source : "local_static_manufacturers";
      } else {
        nextSources.manufacturers = "local_static_manufacturers";
      }

      setSources((current) => ({ ...nextSources, customerCorner: current.customerCorner }));
    });

    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    if (!catalogVisible) return;
    let active = true;
    setFeaturedStatus("loading");
    setFeatured(null);
    (home ? fetchHomeFeaturedProducts() : fetchFeaturedCatalogProducts(8)).then((result) => {
      if (active) {
        setFeatured(result);
        setFeaturedStatus("ready");
      }
    }).catch(() => {
      if (active) setFeaturedStatus("failed");
    });
    return () => { active = false; };
  }, [catalogVisible, home, featuredAttempt]);

  useEffect(() => {
    const fallbackSources = Object.entries(sources).filter(([, source]) => source.includes("fallback") || source.includes("local_static"));
    if (fallbackSources.length) {
      console.warn("Storefront is using fallback content", Object.fromEntries(fallbackSources));
    }
  }, [sources]);

  return {
    departments,
    banners,
    catalogs,
    manufacturers,
    customerCorner,
    featuredStatus,
    retryFeatured: () => setFeaturedAttempt(previous => previous + 1),
    recommendedProducts: featured?.products || [],
    homeProducts: featured?.source === "erp_website_featured_product" ? featured.products.slice(0, 4) : [],
    sources
  };
}

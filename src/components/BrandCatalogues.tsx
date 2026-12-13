import { ArrowUpRight, Download, FileText } from "lucide-react";
import type { WebsiteCatalogDownload } from "../types";
import "../styles/brand-catalogues.css";

type Props = {
  catalogs: WebsiteCatalogDownload[];
  loading: boolean;
};

export function BrandCatalogues({ catalogs, loading }: Props) {
  return (
    <section id="ideas" className="shell section brand-catalogues" aria-labelledby="ideas-heading" tabIndex={-1}>
      <div className="section-heading">
        <h2 id="ideas-heading">Browse for ideas</h2>
        {catalogs.length > 0 && <p>Explore product ranges by brand.</p>}
      </div>
      {!catalogs.length && (loading
        ? <p role="status">Loading catalogues…</p>
        : <p>Looking for a catalogue? <a href="/catalog#contact">Contact our team</a> for a copy.</p>)}
      <div className="brand-catalogues__grid">
        {catalogs.map(catalog => (
          <article key={catalog.id}>
            <FileText aria-hidden="true" size={23} />
            <div>
              <h3>{catalog.brand || catalog.title}</h3>
              <p>{catalog.title !== catalog.brand ? catalog.title : catalog.description || "Product catalogue"}</p>
            </div>
            <div className="brand-catalogues__links">
              <a href={catalog.fileUrl} target="_blank" rel="noopener noreferrer"
                aria-label={`View ${catalog.title} in a new tab`}>View <ArrowUpRight aria-hidden="true" size={16} /></a>
              <a href={catalog.fileUrl} download target="_blank" rel="noopener noreferrer"
                aria-label={`Download ${catalog.title} PDF`}><Download aria-hidden="true" size={16} /> Download PDF</a>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

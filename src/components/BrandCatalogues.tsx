import { useState } from "react";
import { ArrowUpRight, ChevronDown, Download, Search } from "lucide-react";
import type { WebsiteCatalogDownload } from "../types";
import "../styles/brand-catalogues.css";

type Props = {
  catalogs: WebsiteCatalogDownload[];
  loading: boolean;
};

function matchText(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function Resource({ catalog }: { catalog: WebsiteCatalogDownload }) {
  const { title, brand, isPdf, sourceLabel, fileUrl } = catalog;
  const subtitle = title.startsWith(brand + " — ") ? title.slice(brand.length + 3) : title;
  return (
    <article>
      <div>
        <h3>{brand}</h3>
        {subtitle !== brand && <p>{subtitle}</p>}
      </div>
      <div className="brand-catalogues__links">
        {isPdf && <a href={fileUrl} target="_blank" rel="noopener noreferrer"
          aria-label={"View " + title + " PDF in a new tab"}>View <ArrowUpRight aria-hidden="true" size={16} /></a>}
        <a href={fileUrl} download={isPdf} target="_blank" rel="noopener noreferrer"
          aria-label={sourceLabel + " — " + title}>
          {sourceLabel}
          {isPdf ? <Download aria-hidden="true" size={16} /> : <ArrowUpRight aria-hidden="true" size={16} />}
        </a>
      </div>
    </article>
  );
}

export function BrandCatalogues({ catalogs, loading }: Props) {
  const [search, setSearch] = useState("");
  const terms = matchText(search.trim()).split(/\s+/);
  const searching = Boolean(search.trim());
  const groups = new Map<string, WebsiteCatalogDownload[]>();
  for (const item of catalogs) {
    const text = matchText([item.category, item.brand, item.title].join(" "));
    if (searching && !terms.every(term => text.includes(term))) continue;
    const entries = groups.get(item.category) || [];
    entries.push(item);
    groups.set(item.category, entries);
  }
  return (
    <section id="ideas" className="shell section brand-catalogues" aria-labelledby="ideas-heading" tabIndex={-1}>
      <div className="section-heading">
        <h2 id="ideas-heading">Browse for ideas</h2>
        {catalogs.length > 0 && <label className="brand-catalogues__search">
          <Search aria-hidden="true" size={18} />
          <input type="search" value={search} onChange={event => setSearch(event.target.value)}
            aria-label="Search catalogues by brand or category" placeholder="Search by brand or category" />
        </label>}
      </div>
      {!catalogs.length && (loading
        ? <p role="status">Loading catalogues…</p>
        : <p>Looking for a catalogue? <a href="/catalog#contact">Contact our team</a> for a copy.</p>)}
      {catalogs.length > 0 && !groups.size && <p role="status">No matching catalogues. Try another brand or category.</p>}
      {Array.from(groups, ([category, entries], index) => (
        <details key={category + (searching ? "-search" : "")} open={searching || index === 0}>
          <summary>
            <span>{category}</span>
            <span className="brand-catalogues__count">{entries.length}</span>
            <ChevronDown aria-hidden="true" size={18} />
          </summary>
          <div className="brand-catalogues__grid">
            {entries.map(item => <Resource key={item.id} catalog={item} />)}
          </div>
        </details>
      ))}
    </section>
  );
}

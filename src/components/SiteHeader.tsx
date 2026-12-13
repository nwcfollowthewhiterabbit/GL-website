import { useEffect, useRef, useState } from "react";
import { ArrowRight, Mail, MapPin, Moon, Phone, ShoppingCart, Sun, UserRound } from "lucide-react";
import { legacyBrand } from "../data/legacyContent";
import type { ColorTheme } from "../hooks/useTheme";

type SiteHeaderProps = {
  quoteCount: number;
  theme: ColorTheme;
  onToggleTheme: () => void;
  onOpenQuote: () => void;
};

export function SiteHeader({ quoteCount, theme, onToggleTheme, onOpenQuote }: SiteHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const linksRef = useRef<HTMLDivElement>(null);

  function closeMenu() {
    setMenuOpen(false);
  }

  useEffect(() => {
    if (!menuOpen) return;
    linksRef.current?.querySelector("a")?.focus({ preventScroll: true });

    function handlePointerDown(event: PointerEvent) {
      if (!linksRef.current?.contains(event.target as Node) && !triggerRef.current?.contains(event.target as Node)) {
        closeMenu();
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        closeMenu();
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  return (
    <>
      <div className="topbar">
        <div className="shell topbar__inner">
          <div className="topbar__group">
            <MapPin />
            <span>{legacyBrand.address}</span>
          </div>
          <div className="topbar__group">
            <Phone />
            <span>+679 670 2222</span>
            <Mail />
            <span>buy@greenleafpacific.com</span>
          </div>
        </div>
      </div>

      <nav className="nav" aria-label="Main navigation">
        <div className="shell nav__inner">
          <a className="brand" href="/" aria-label="Green Leaf Pacific home">
            <span className="brand__mark brand__mark--image">
              <img src={legacyBrand.logo} alt="" />
            </span>
            <span>
              <span className="brand__name">Green Leaf Pacific</span>
              <span className="brand__sub">Hospitality supply marketplace</span>
            </span>
          </a>
          <button type="button" className="nav__menu-toggle" ref={triggerRef}
            onClick={() => setMenuOpen(open => !open)} aria-controls="site-navigation-links" aria-expanded={menuOpen}>
            Menu
          </button>
          <div className="nav__links" id="site-navigation-links" ref={linksRef} data-open={menuOpen}>
            <a href="/catalog#brands" onClick={closeMenu}>Brands</a>
            <a href="/catalog#ideas" onClick={closeMenu}>Browse for ideas</a>
            <a href="/catalog#service" onClick={closeMenu}>Service</a>
            <a href="/account" onClick={closeMenu}>Account</a>
            <a href="/catalog#contact" onClick={closeMenu}>Contact</a>
          </div>
          <div className="nav__actions">
            <a
              className="icon-button nav__account-button"
              href="/account"
              aria-label="Customer account"
              title="Customer account"
              onClick={closeMenu}
            >
              <UserRound />
            </a>
            <button
              type="button"
              className="icon-button nav__theme-button"
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              aria-pressed={theme === "dark"}
              title={theme === "dark" ? "Light theme" : "Dark theme"}
              onClick={onToggleTheme}
            >
              {theme === "dark" ? <Sun /> : <Moon />}
            </button>
            <button type="button" className="icon-button" aria-label="Cart" title="Cart" onClick={onOpenQuote}>
              <ShoppingCart />
              {quoteCount ? <span className="cart-badge">{quoteCount}</span> : null}
            </button>
            <button type="button" className="primary-button" onClick={onOpenQuote}>
              Cart <ArrowRight />
            </button>
          </div>
        </div>
      </nav>
    </>
  );
}

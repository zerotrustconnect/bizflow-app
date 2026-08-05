"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { collection, doc, onSnapshot, query, orderBy } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import SummaryPanel from "@/components/SummaryPanel";
import PosPanel from "@/components/PosPanel";
import SalesHistoryPanel from "@/components/SalesHistoryPanel";
import MenuManager from "@/components/MenuManager";
import ExpensesPanel from "@/components/ExpensesPanel";
import SettingsPanel from "@/components/SettingsPanel";
import AnalyticsPanel from "@/components/AnalyticsPanel";
import InventoryPanel from "@/components/InventoryPanel";
import PurchasesPanel from "@/components/PurchasesPanel";
import ContactsPanel from "@/components/ContactsPanel";
import SearchableSelect from "@/components/SearchableSelect";

export default function AdminPage() {
  const router = useRouter();
  const [user, setUser] = useState(undefined);
  const [tab, setTab] = useState("summary");
  const [editSale, setEditSale] = useState(null);
  const [settings, setSettings] = useState(null);
  const [shops, setShops] = useState([]);
  const [shopChoice, setShopChoice] = useState("");
  const [isSuper, setIsSuper] = useState(null); // null = checking
  const [moreOpen, setMoreOpen] = useState(false); // bottom-nav "More" sheet (mobile/tablet)
  const headerRef = useRef(null);
  const secondaryRef = useRef(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      if (!u) router.replace("/login");
      else setUser(u);
    });
    return unsub;
  }, [router]);

  useEffect(() => {
    const u1 = onSnapshot(
      doc(db, "settings", "app"),
      (snap) => setSettings(snap.exists() ? snap.data() : {}),
      () => setSettings({}) // rules not published yet — don't block the page
    );
    const u2 = onSnapshot(
      query(collection(db, "shops"), orderBy("createdAt")),
      (snap) => setShops(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setShops([])
    );
    return () => { u1(); u2(); };
  }, []);

  useEffect(() => {
    const saved = typeof window !== "undefined" && localStorage.getItem("bizflow-shop");
    if (saved) setShopChoice(saved);
  }, []);

  // Both .admin-header-sticky and .admin-topbar-secondary are sticky (the
  // second one only from 1025px up — see globals.css), so anything below
  // them that needs to know exactly where their pinned content ends
  // (New Sale's Current Order card is position:fixed and needs a `top`
  // that clears them — see .pos-cart-card/--sticky-h in globals.css) can't
  // use a guessed pixel value: the tab row wraps to a second line at some
  // widths/shop-name lengths, which changes that height. Measure it for
  // real and publish it as --sticky-h.
  //
  // Uses getBoundingClientRect().bottom (the element's actual rendered
  // bottom edge relative to the viewport) rather than summing two
  // offsetHeight values — summing assumes the two pieces stack with zero
  // gap in a specific order, which is one more thing that can quietly
  // drift out of sync with the real layout. Reading the bottom edge
  // directly can't be wrong about that.
  useEffect(() => {
    function measure() {
      let bottom = 0;
      if (headerRef.current) {
        bottom = Math.max(bottom, headerRef.current.getBoundingClientRect().bottom);
      }
      if (secondaryRef.current && window.getComputedStyle(secondaryRef.current).position === "sticky") {
        bottom = Math.max(bottom, secondaryRef.current.getBoundingClientRect().bottom);
      }
      document.documentElement.style.setProperty("--sticky-h", Math.max(0, Math.round(bottom)) + "px");
    }
    measure();
    // Re-measure a beat after mount too — a logo image finishing its load
    // can grow the brand row after the very first paint, and the initial
    // ResizeObserver callback can occasionally land before that.
    const t = setTimeout(measure, 300);
    const ro = new ResizeObserver(measure);
    if (headerRef.current) ro.observe(headerRef.current);
    if (secondaryRef.current) ro.observe(secondaryRef.current);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { passive: true });
    return () => {
      clearTimeout(t);
      ro.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure);
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    (async () => {
      try {
        const t = await user.getIdToken();
        const r = await fetch("/api/me", { headers: { Authorization: "Bearer " + t } });
        const d = await r.json();
        if (alive) setIsSuper(d.superAdmin === true);
      } catch {
        if (alive) setIsSuper(false);
      }
    })();
    return () => { alive = false; };
  }, [user]);

  const role = useMemo(() => {
    if (!user || settings === null || isSuper === null) return null;
    if (isSuper) return "owner"; // super admin: full access, resolved server-side
    const owners = (settings.ownerEmails || []).map((e) => String(e).toLowerCase().trim()).filter(Boolean);
    if (owners.length === 0) return "owner"; // not configured yet — don't lock anyone out
    return owners.includes((user.email || "").toLowerCase()) ? "owner" : "shopkeeper";
  }, [user, settings, isSuper]);

  const defaultShopId = shops[0]?.id || null;
  const validChoice = shops.some((s) => s.id === shopChoice);
  const shopId = validChoice ? shopChoice : defaultShopId;

  function pickShop(id) {
    setShopChoice(id);
    if (typeof window !== "undefined") localStorage.setItem("bizflow-shop", id);
  }

  function goEditSale(sale) {
    setEditSale(sale);
    setTab("pos");
  }

  // Land at the top of the page every time a tab is opened, instead of
  // keeping whatever scroll position was left from the previous tab.
  useEffect(() => {
    if (typeof window !== "undefined") window.scrollTo(0, 0);
  }, [tab]);

  if (!user || role === null) {
    return <p style={{ padding: 40, textAlign: "center" }}>Loading…</p>;
  }

  const TABS =
    role === "owner"
      ? [
          { id: "summary", label: "📊 Summary" },
          { id: "pos", label: "🧾 New Sale" },
          { id: "history", label: "📜 Sales History" },
          { id: "menu", label: "🍽️ Menu Items" },
          { id: "purchases", label: "🛒 Purchases" },
          { id: "expenses", label: "🧺 Expenses" },
          { id: "inventory", label: "📦 Inventory" },
          { id: "analytics", label: "📈 Analytics" },
          { id: "settings", label: "⚙️ Settings" },
          { id: "contacts", label: "📞 Contacts" },
        ]
      : [
          { id: "pos", label: "🧾 New Sale" },
          { id: "history", label: "📜 Sales History" },
        ];
  const activeTab = TABS.some((t) => t.id === tab) ? tab : "pos";

  const panelProps = { role, shopId, defaultShopId, shops, settings: settings || {}, isSuper };
  const currentShop = shops.find((s) => s.id === shopId);

  // Bottom nav (mobile/tablet): the handful of tabs used constantly during a
  // shift (Summary, New Sale, Sales History, Menu Items) sit directly on the bar
  // so they're a single thumb-tap away; everything else lives behind "More".
  // Small tab sets (shopkeeper: New Sale + Sales History) just show as-is —
  // there's nothing left over to hide.
  const PRIMARY_IDS = ["summary", "pos", "history", "menu"];
  const primaryTabs = PRIMARY_IDS.map((id) => TABS.find((t) => t.id === id)).filter(Boolean);
  const overflowTabs = TABS.filter((t) => !primaryTabs.some((p) => p.id === t.id));
  const needsMore = TABS.length > 5;
  const bottomItems = needsMore
    ? [...primaryTabs.slice(0, 4), { id: "__more", label: "☰ More" }]
    : TABS;

  function splitLabel(label) {
    const idx = label.indexOf(" ");
    return idx === -1 ? [label, ""] : [label.slice(0, idx), label.slice(idx + 1)];
  }

  function selectBottomTab(id) {
    if (id === "__more") { setMoreOpen(true); return; }
    setTab(id);
  }

  return (
    <div>
      {/* Desktop (web view): everything — logo, name, role badge, shop
          picker, "View menu screen"/"Sign out" — renders as one single
          sticky row again, same as before the mobile split (see
          .admin-topbar-desktop-controls, shown only >=1025px).
          Mobile/tablet: only the logo/name/role badge stay pinned; the
          shop picker and actions render a second time further down in
          .admin-topbar-secondary (shown only <1025px there) as a normal,
          non-sticky row, so the pinned area stays small on a phone. Both
          copies share the same state (shopId, pickShop, signOut) so they
          can never drift out of sync — only one is ever visible at once. */}
      <div className="admin-header-sticky" ref={headerRef}>
        <div className="admin-topbar admin-topbar-brand">
          <div className="admin-topbar-brand-row">
            <div className="logo">
              {currentShop?.logo ? (
                <img className="logo-mark logo-mark-img" src={currentShop.logo} alt="Logo" />
              ) : (
                <span className="logo-mark">🧃</span>
              )}
              Juice &amp; <span>Chaat</span> Junction
            </div>
            <span className="topbar-divider" />
            <span className={"role-chip" + (role === "owner" ? " owner" : "")}>
              {isSuper ? "👑 Super Admin" : role === "owner" ? "Owner" : "Shopkeeper"}
            </span>

            <div className="admin-topbar-desktop-controls">
              {shops.length > 0 && (
                <SearchableSelect
                  className="shop-select"
                  value={shopId || ""}
                  options={shops.map((s) => ({ value: s.id, label: `📍 ${s.name}` }))}
                  onChange={pickShop}
                />
              )}
              <Link
                href={shopId ? "/?shop=" + shopId : "/"}
                target="_blank"
                className="topbar-link"
              >
                View menu screen ↗
              </Link>
              <button className="btn-topbar-signout" onClick={() => signOut(auth)}>Sign out</button>
            </div>
          </div>
        </div>
      </div>

      <div className="admin-topbar-secondary" ref={secondaryRef}>
        <div className="admin-topbar">
          <div className="admin-topbar-top admin-topbar-mobile-controls">
            <div className="row admin-brand-group">
              {shops.length > 0 && (
                <SearchableSelect
                  className="shop-select"
                  value={shopId || ""}
                  options={shops.map((s) => ({ value: s.id, label: `📍 ${s.name}` }))}
                  onChange={pickShop}
                />
              )}
            </div>
            <div className="row admin-actions-group">
              <Link
                href={shopId ? "/?shop=" + shopId : "/"}
                target="_blank"
                className="topbar-link"
              >
                View menu screen ↗
              </Link>
              <button className="btn-topbar-signout" onClick={() => signOut(auth)}>Sign out</button>
            </div>
          </div>

          <div className="admin-tabs-band">
            <div className="admin-tabs-row">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  className={"tab" + (activeTab === t.id ? " active" : "")}
                  onClick={() => setTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="container">
        {activeTab === "summary" && role === "owner" && (
          <SummaryPanel
            {...panelProps}
            onNewSale={() => setTab("pos")}
            onViewMenu={() => setTab("menu")}
            onViewHistory={() => setTab("history")}
            onViewInventory={() => setTab("inventory")}
          />
        )}
        {activeTab === "analytics" && role === "owner" && <AnalyticsPanel {...panelProps} />}
        {activeTab === "pos" && (
          <PosPanel {...panelProps} initialEdit={editSale} onEditConsumed={() => setEditSale(null)} />
        )}
        {activeTab === "history" && <SalesHistoryPanel {...panelProps} onEdit={goEditSale} />}
        {activeTab === "menu" && role === "owner" && <MenuManager {...panelProps} />}
        {activeTab === "purchases" && role === "owner" && <PurchasesPanel {...panelProps} />}
        {activeTab === "expenses" && role === "owner" && <ExpensesPanel {...panelProps} />}
        {activeTab === "inventory" && role === "owner" && <InventoryPanel {...panelProps} />}
        {activeTab === "settings" && role === "owner" && (
          <SettingsPanel
            settings={settings || {}}
            shops={shops}
            shopId={shopId}
            defaultShopId={defaultShopId}
            userEmail={user.email}
            isSuper={isSuper}
          />
        )}
        {activeTab === "contacts" && role === "owner" && <ContactsPanel {...panelProps} />}
      </div>

      <nav className="bottom-nav" aria-label="Primary">
        {bottomItems.map((t) => {
          const [icon, text] = splitLabel(t.label);
          const isActive = t.id === "__more" ? moreOpen || overflowTabs.some((o) => o.id === activeTab) : activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              className={"bottom-nav-item" + (isActive ? " active" : "")}
              onClick={() => selectBottomTab(t.id)}
            >
              <span className="bottom-nav-icon">{icon}</span>
              <span className="bottom-nav-text">{text}</span>
            </button>
          );
        })}
      </nav>

      {moreOpen && (
        <div className="kiosk-overlay bottom-sheet-overlay" onClick={() => setMoreOpen(false)}>
          <div className="bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="bottom-sheet-handle" />
            <p className="confirm-heading" style={{ marginBottom: 6 }}>More</p>
            <div className="bottom-sheet-list">
              {overflowTabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={"bottom-sheet-row" + (activeTab === t.id ? " active" : "")}
                  onClick={() => { setTab(t.id); setMoreOpen(false); }}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

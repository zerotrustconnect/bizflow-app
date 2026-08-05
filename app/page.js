"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { collection, doc, onSnapshot, query, orderBy } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr } from "@/lib/format";
import { matchShop, sortForMenuBoard } from "@/lib/constants";
import { resolveAutoImage } from "@/lib/autoImage";
import { openNowInfo } from "@/lib/hours";

// Small pill toggle shown on both views — kept as one shared bit of JSX so
// the two view renders can't drift out of sync.
function ViewToggle({ view, setView }) {
  return (
    <div className="menu-view-toggle" role="group" aria-label="Menu view">
      <button
        type="button"
        className={"menu-view-btn" + (view === "grid" ? " active" : "")}
        onClick={() => setView("grid")}
      >
        🔲 Menu view
      </button>
      <button
        type="button"
        className={"menu-view-btn" + (view === "board" ? " active" : "")}
        onClick={() => setView("board")}
      >
        📋 Board view
      </button>
    </div>
  );
}

// Subtle staff-only entry point, next to the view toggle so it's reachable
// without scrolling to the footer — but small and low-contrast enough that
// customers browsing the menu don't mistake it for something they need.
// The footer's "Owner login · Shopkeeper login" links stay as-is too.
function StaffAccess() {
  const [open, setOpen] = useState(false);
  return (
    <div className="staff-access">
      <button
        type="button"
        className="staff-access-btn"
        aria-label="Staff login"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        🔒
      </button>
      {open && (
        <>
          <div className="staff-access-scrim" onClick={() => setOpen(false)} />
          <div className="staff-access-panel" role="menu">
            <Link href="/login?as=owner" className="staff-access-link" role="menuitem">
              👤 Owner login
            </Link>
            <Link href="/login?as=shopkeeper" className="staff-access-link" role="menuitem">
              🧑‍🍳 Shopkeeper login
            </Link>
          </div>
        </>
      )}
    </div>
  );
}

// Single header template shared, unchanged, by both views — the board view's
// original markup, reused as-is for the grid view too, so the two can never
// visually drift apart again.
function MenuHeader({ shopLogo, shopName, shopHours, view, pickView, selectedShop, now }) {
  const hoursInfo = shopHours ? openNowInfo(shopHours) : null;
  return (
    <div className="menu-header-sticky">
      <div className="menu-header">
        <div className="menu-title-block">
          <div className="menu-title" style={{ display: "flex", alignItems: "center", gap: 16 }}>
            {shopLogo && <img className="menu-logo" src={shopLogo} alt="logo" />}
            <span>{shopName || "Menu"}</span>
          </div>
          {hoursInfo && (
            <p className={"menu-hours-line" + (hoursInfo.open ? " open" : " closed")}>🕒 {hoursInfo.label}</p>
          )}
        </div>
        <div className="row" style={{ gap: 18 }}>
          <ViewToggle view={view} setView={pickView} />
          <StaffAccess />
          <Link href={selectedShop ? "/order?shop=" + selectedShop : "/order"} className="self-order-btn">
            🛒 Self Order
          </Link>
          <div className="menu-date">
            {now &&
              now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" }) +
                " · " +
                now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function MenuDisplay() {
  const [items, setItems] = useState([]);
  const [shops, setShops] = useState([]);
  const [settings, setSettings] = useState({});
  const [shopParam, setShopParam] = useState("");
  const [now, setNow] = useState(null);
  const [failed, setFailed] = useState({});

  // "grid" (New Sale-style browsing) is the default; "board" is the
  // original digital-signage style. Remembered per-browser so a repeat
  // visitor (or the counter monitor, if someone switches it once) keeps
  // whichever view they picked.
  const [view, setView] = useState("grid");
  const [search, setSearch] = useState("");
  const [activeGroupKey, setActiveGroupKey] = useState("all");

  useEffect(() => {
    const q = query(collection(db, "menuItems"), orderBy("name"));
    const u1 = onSnapshot(q, (snap) =>
      setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u2 = onSnapshot(query(collection(db, "shops"), orderBy("createdAt")), (snap) =>
      setShops(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const u3 = onSnapshot(doc(db, "settings", "app"), (snap) =>
      setSettings(snap.exists() ? snap.data() : {})
    );
    return () => { u1(); u2(); u3(); };
  }, []);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("shop");
    if (p) setShopParam(p);
  }, []);

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const saved = typeof window !== "undefined" && localStorage.getItem("bizflow-menu-view");
    if (saved === "board" || saved === "grid") setView(saved);
  }, []);

  function pickView(v) {
    setView(v);
    if (typeof window !== "undefined") localStorage.setItem("bizflow-menu-view", v);
  }

  const defaultShopId = shops[0]?.id || null;
  const selectedShop = shops.some((s) => s.id === shopParam) ? shopParam : defaultShopId;
  const shopObj = shops.find((s) => s.id === selectedShop) || null;
  const shopName = shopObj?.name || "";
  const shopLogo = shopObj?.logo || "";
  const shopHours = shopObj?.hours || null;
  const showQty = settings.showQuantityOnMenu === true;

  const visible = items
    .filter((i) => matchShop(i.shopId, selectedShop, defaultShopId))
    .sort((a, b) => (a.available === false ? 1 : 0) - (b.available === false ? 1 : 0));
  const categories = sortForMenuBoard([...new Set(visible.map((i) => i.category || "Menu"))]);

  // Grid view only shows in-stock items — same as the New Sale item picker.
  // Category order matches the Self Order page (and board view): customer
  // relevance, not alphabetical — juices/chaat/snacks first, packaged
  // drinks/water/add-ons last.
  const available = visible.filter((i) => i.available !== false);
  const availableCats = sortForMenuBoard([...new Set(available.map((i) => i.category || "Menu"))]);
  const navGroups = [
    { key: "all", label: "All items", cats: availableCats },
    ...availableCats.map((c) => ({ key: c, label: c, cats: [c] })),
  ];
  const currentGroup = navGroups.find((g) => g.key === activeGroupKey) || navGroups[0] || null;
  const groupCats = currentGroup ? currentGroup.cats : availableCats;
  const term = search.trim().toLowerCase();
  const shown = available.filter(
    (i) =>
      groupCats.includes(i.category || "Menu") &&
      (!term || i.name.toLowerCase().includes(term) || (i.variant || "").toLowerCase().includes(term))
  );
  const shownCategories = groupCats.filter((c) => shown.some((i) => (i.category || "Menu") === c));
  // Relevance order for the grid view: bestsellers first within each
  // category, otherwise the existing (alphabetical) order is kept — sort()
  // is stable, so ties don't get reshuffled.
  const shownRelevance = [...shown].sort((a, b) => (b.bestseller === true) - (a.bestseller === true));

  function itemImg(i, onErrorKey) {
    const auto = resolveAutoImage(i);
    const src = i.image || (!failed[onErrorKey] && auto.url ? auto.url : null);
    return { src, emoji: auto.emoji };
  }

  if (view === "board") {
    return (
      <div className="menu-screen">
        <MenuHeader
          shopLogo={shopLogo}
          shopName={shopName}
          shopHours={shopHours}
          view={view}
          pickView={pickView}
          selectedShop={selectedShop}
          now={now}
        />

        <div className="menu-screen-body">
          {visible.length === 0 ? (
            <p className="menu-empty">Menu is being updated… add items from the admin dashboard.</p>
          ) : (
            <div className="menu-grid">
              {categories.map((cat) => (
                <div className="menu-category" key={cat}>
                  <h2>{cat}</h2>
                  {showQty && (
                    <div className="menu-cols">
                      <span>Item</span>
                      <span>Quantity&nbsp;&nbsp;&nbsp;&nbsp;Price</span>
                    </div>
                  )}
                  {visible
                    .filter((i) => (i.category || "Menu") === cat)
                    .map((i) => {
                      const oos = i.available === false;
                      const { src, emoji } = itemImg(i, i.id);
                      return (
                        <div className={"menu-item" + (oos ? " oos" : "")} key={i.id}>
                          <span className="menu-item-left">
                            {src ? (
                              <img
                                className="menu-thumb"
                                src={src}
                                alt={i.name}
                                onError={() => setFailed((f) => ({ ...f, [i.id]: true }))}
                              />
                            ) : (
                              <span className="menu-thumb-ph emoji">{emoji}</span>
                            )}
                            <span>{i.name}</span>
                            {i.bestseller && <span className="bestseller-tag">🔥 Bestseller</span>}
                          </span>
                          <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                            {oos ? (
                              <span className="oos-tag">Out of stock</span>
                            ) : (
                              <span className="instock-dot">● In stock</span>
                            )}
                            {showQty && <span className="menu-qty">{i.variant || ""}</span>}
                            <span className="menu-price">{inr(i.price)}</span>
                          </span>
                        </div>
                      );
                    })}
                </div>
              ))}
            </div>
          )}

          <div className="menu-footer">
            Prices update live · <Link href="/login?as=owner" style={{ color: "inherit" }}>Owner login</Link> · <Link href="/login?as=shopkeeper" style={{ color: "inherit" }}>Shopkeeper login</Link>
          </div>
        </div>
      </div>
    );
  }

  // ---------- grid view (New Sale-style browsing) ----------
  return (
    <div className="menu-grid-page">
      <MenuHeader
        shopLogo={shopLogo}
        shopName={shopName}
        shopHours={shopHours}
        view={view}
        pickView={pickView}
        selectedShop={selectedShop}
        now={now}
      />

      <div className="menu-grid-body">
        {available.length === 0 ? (
          <p className="menu-empty">Menu is being updated… add items from the admin dashboard.</p>
        ) : (
          <>
            <div className="row" style={{ margin: "16px 0" }}>
              <input
                className="input"
                style={{ maxWidth: 320 }}
                placeholder="🔍 Search item…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="kiosk-body">
              <div className="kiosk-sidebar">
                {navGroups.map((g) => (
                  <button
                    key={g.key}
                    type="button"
                    className={"kiosk-nav-btn" + (currentGroup && g.key === currentGroup.key ? " active" : "")}
                    onClick={() => setActiveGroupKey(g.key)}
                  >
                    {g.label}
                  </button>
                ))}
              </div>

              <div className="kiosk-content">
                {shown.length === 0 && <div className="card muted">No items match your search.</div>}
                {shownCategories.map((cat) => (
                  <div key={cat} style={{ marginBottom: 18 }}>
                    {shownCategories.length > 1 && <p className="pos-cat-head">{cat}</p>}
                    <div className="pos-items">
                      {shownRelevance
                        .filter((i) => (i.category || "Menu") === cat)
                        .map((i) => {
                          const { src, emoji } = itemImg(i, "grid-" + i.id);
                          return (
                            <div className="pos-item" key={i.id}>
                              {src ? (
                                <img
                                  className="pos-thumb"
                                  src={src}
                                  alt=""
                                  onError={() => setFailed((f) => ({ ...f, ["grid-" + i.id]: true }))}
                                />
                              ) : (
                                <span className="pos-thumb-ph">{emoji}</span>
                              )}
                              <div className="n">
                                {i.name}
                                {i.bestseller && <span className="bestseller-tag small">🔥 Best</span>}
                                {i.variant && <div className="variant-tag">{i.variant}</div>}
                              </div>
                              <div className="p">{inr(i.price)}</div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        <div className="menu-footer">
          Prices update live · <Link href="/login?as=owner" style={{ color: "inherit" }}>Owner login</Link> · <Link href="/login?as=shopkeeper" style={{ color: "inherit" }}>Shopkeeper login</Link>
        </div>
      </div>
    </div>
  );
}

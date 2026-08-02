"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { collection, doc, onSnapshot, query, orderBy } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr } from "@/lib/format";
import { matchShop, sortForMenuBoard } from "@/lib/constants";
import { resolveAutoImage } from "@/lib/autoImage";

export default function MenuDisplay() {
  const [items, setItems] = useState([]);
  const [shops, setShops] = useState([]);
  const [settings, setSettings] = useState({});
  const [shopParam, setShopParam] = useState("");
  const [now, setNow] = useState(null);
  const [failed, setFailed] = useState({});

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

  const defaultShopId = shops[0]?.id || null;
  const selectedShop = shops.some((s) => s.id === shopParam) ? shopParam : defaultShopId;
  const shopObj = shops.find((s) => s.id === selectedShop) || null;
  const shopName = shopObj?.name || "";
  const shopLogo = shopObj?.logo || "";
  const showQty = settings.showQuantityOnMenu === true;

  const visible = items
    .filter((i) => matchShop(i.shopId, selectedShop, defaultShopId))
    .sort((a, b) => (a.available === false ? 1 : 0) - (b.available === false ? 1 : 0));
  const categories = sortForMenuBoard([...new Set(visible.map((i) => i.category || "Menu"))]);

  return (
    <div className="menu-screen">
      <div className="menu-header">
        <div className="menu-title" style={{ display: "flex", alignItems: "center", gap: 16 }}>
          {shopLogo && <img className="menu-logo" src={shopLogo} alt="logo" />}
          <span>{shopName || "Menu"}</span>
        </div>
        <div className="row" style={{ gap: 18 }}>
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
                  return (
                    <div className={"menu-item" + (oos ? " oos" : "")} key={i.id}>
                      <span className="menu-item-left">
                        {(() => {
                          const auto = resolveAutoImage(i);
                          const src = i.image || (!failed[i.id] && auto.url ? auto.url : null);
                          return src ? (
                            <img
                              className="menu-thumb"
                              src={src}
                              alt={i.name}
                              onError={() => setFailed((f) => ({ ...f, [i.id]: true }))}
                            />
                          ) : (
                            <span className="menu-thumb-ph emoji">{auto.emoji}</span>
                          );
                        })()}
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
  );
}

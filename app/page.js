"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { collection, onSnapshot, query, orderBy } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { inr } from "@/lib/format";

export default function MenuDisplay() {
  const [items, setItems] = useState([]);
  const [now, setNow] = useState(null);

  // Live menu from Firestore
  useEffect(() => {
    const q = query(collection(db, "menuItems"), orderBy("name"));
    const unsub = onSnapshot(q, (snap) => {
      setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    return unsub;
  }, []);

  // Live clock
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  const visible = items.filter((i) => i.available !== false);
  const categories = [...new Set(visible.map((i) => i.category || "Menu"))].sort();

  return (
    <div className="menu-screen">
      <div className="menu-header">
        <div className="menu-title">
          Biz<span>Flow</span> Menu
        </div>
        <div className="menu-date">
          {now &&
            now.toLocaleDateString("en-IN", {
              weekday: "long",
              day: "numeric",
              month: "long",
            }) +
              " · " +
              now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="menu-empty">
          Menu is being updated… add items from the admin dashboard.
        </p>
      ) : (
        <div className="menu-grid">
          {categories.map((cat) => (
            <div className="menu-category" key={cat}>
              <h2>{cat}</h2>
              {visible
                .filter((i) => (i.category || "Menu") === cat)
                .map((i) => (
                  <div className="menu-item" key={i.id}>
                    <span>{i.name}{i.variant ? <span style={{ color: "#8fa3c0", fontSize: "0.8em" }}> · {i.variant}</span> : null}</span>
                    <span className="menu-price">{inr(i.price)}</span>
                  </div>
                ))}
            </div>
          ))}
        </div>
      )}

      <div className="menu-footer">
        Prices update live · <Link href="/login" style={{ color: "inherit" }}>Owner login</Link>
      </div>
    </div>
  );
}

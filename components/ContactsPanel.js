"use client";

import { useState } from "react";
import MyShopPanel from "@/components/MyShopPanel";
import VendorsPanel from "@/components/VendorsPanel";

export default function ContactsPanel({ shopId, defaultShopId, shops }) {
  const [sub, setSub] = useState("shop");

  return (
    <div>
      <p className="section-title" style={{ marginTop: 0 }}>📞 Contacts</p>
      <div className="subtabs">
        <button type="button" className={"subtab" + (sub === "shop" ? " active" : "")} onClick={() => setSub("shop")}>
          🏪 My Shop
        </button>
        <button type="button" className={"subtab" + (sub === "vendors" ? " active" : "")} onClick={() => setSub("vendors")}>
          🤝 Vendors
        </button>
      </div>

      {sub === "shop" && <MyShopPanel shopId={shopId} shops={shops} />}
      {sub === "vendors" && <VendorsPanel shopId={shopId} defaultShopId={defaultShopId} />}
    </div>
  );
}

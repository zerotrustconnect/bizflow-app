"use client";

import { useState } from "react";
import VendorsPanel from "@/components/VendorsPanel";
import CustomersPanel from "@/components/CustomersPanel";

export default function ContactsPanel({ shopId, defaultShopId }) {
  const [sub, setSub] = useState("vendors");

  return (
    <div>
      <p className="section-title" style={{ marginTop: 0 }}>📞 Contacts</p>
      <div className="subtabs">
        <button type="button" className={"subtab" + (sub === "vendors" ? " active" : "")} onClick={() => setSub("vendors")}>
          🤝 Vendors
        </button>
        <button type="button" className={"subtab" + (sub === "customers" ? " active" : "")} onClick={() => setSub("customers")}>
          🧑‍🤝‍🧑 Customers
        </button>
      </div>

      {sub === "vendors" && <VendorsPanel shopId={shopId} defaultShopId={defaultShopId} />}
      {sub === "customers" && <CustomersPanel shopId={shopId} defaultShopId={defaultShopId} />}
    </div>
  );
}

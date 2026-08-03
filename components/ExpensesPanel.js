"use client";

import { useState } from "react";
import OpExPanel from "@/components/OpExPanel";
import CapExPanel from "@/components/CapExPanel";
import AllExpensesPanel from "@/components/AllExpensesPanel";

const SUB_TABS = [
  { id: "opex", label: "💳 OpEx" },
  { id: "capex", label: "🏗️ CapEx" },
  { id: "all", label: "Σ All Expenses" },
];

export default function ExpensesPanel(props) {
  const [subTab, setSubTab] = useState("opex");

  return (
    <div>
      <div className="subtabs">
        {SUB_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={"subtab" + (subTab === t.id ? " active" : "")}
            onClick={() => setSubTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === "opex" && <OpExPanel {...props} />}
      {subTab === "capex" && <CapExPanel {...props} />}
      {subTab === "all" && <AllExpensesPanel {...props} />}
    </div>
  );
}

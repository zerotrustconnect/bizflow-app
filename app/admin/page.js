"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { auth } from "@/lib/firebase";
import SummaryPanel from "@/components/SummaryPanel";
import PosPanel from "@/components/PosPanel";
import MenuManager from "@/components/MenuManager";
import ExpensesPanel from "@/components/ExpensesPanel";

const TABS = [
  { id: "summary", label: "📊 Summary" },
  { id: "pos", label: "🧾 New Sale" },
  { id: "menu", label: "🍽️ Menu Items" },
  { id: "expenses", label: "🧺 Expenses" },
];

export default function AdminPage() {
  const router = useRouter();
  const [user, setUser] = useState(undefined); // undefined = loading
  const [tab, setTab] = useState("pos");

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      if (!u) router.replace("/login");
      else setUser(u);
    });
    return unsub;
  }, [router]);

  if (!user) {
    return <p style={{ padding: 40, textAlign: "center" }}>Loading…</p>;
  }

  return (
    <div>
      <div className="admin-topbar">
        <div className="logo">
          Biz<span>Flow</span> Admin
        </div>
        <div className="row">
          <Link href="/" target="_blank" style={{ color: "#94a3b8", fontSize: 14 }}>
            View menu screen ↗
          </Link>
          <button className="btn-small" onClick={() => signOut(auth)}>
            Sign out
          </button>
        </div>
      </div>

      <div className="container">
        <div className="tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={"tab" + (tab === t.id ? " active" : "")}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "summary" && <SummaryPanel />}
        {tab === "pos" && <PosPanel />}
        {tab === "menu" && <MenuManager />}
        {tab === "expenses" && <ExpensesPanel />}
      </div>
    </div>
  );
}

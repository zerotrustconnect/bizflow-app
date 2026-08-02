"use client";

import { useState } from "react";
import {
  collection, addDoc, updateDoc, deleteDoc, doc, setDoc, serverTimestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { fileToResizedDataUrl } from "@/lib/image";

export default function SettingsPanel({ settings, shops, userEmail }) {
  const [shopName, setShopName] = useState("");
  const [owners, setOwners] = useState((settings.ownerEmails || [userEmail]).join(", "));
  const [savedMsg, setSavedMsg] = useState("");

  async function saveSetting(patch) {
    await setDoc(doc(db, "settings", "app"), patch, { merge: true });
    setSavedMsg("Saved!");
    setTimeout(() => setSavedMsg(""), 2000);
  }

  async function addShop(e) {
    e.preventDefault();
    if (!shopName.trim()) return;
    await addDoc(collection(db, "shops"), {
      name: shopName.trim(),
      createdAt: serverTimestamp(),
    });
    setShopName("");
  }

  async function onPickLogo(e, s) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const url = await fileToResizedDataUrl(file, 300, 0.8);
      await updateDoc(doc(db, "shops", s.id), { logo: url });
    } catch (err) {
      alert(err.message || "Could not process logo.");
    }
  }

  async function removeLogo(s) {
    await updateDoc(doc(db, "shops", s.id), { logo: "" });
  }

  async function renameShop(s) {
    const next = prompt("New name for this shop:", s.name);
    if (!next || !next.trim()) return;
    await updateDoc(doc(db, "shops", s.id), { name: next.trim() });
  }

  async function removeShop(s) {
    if (confirm(`Delete shop "${s.name}"? Its items/sales stay in the database but will fall back to the first shop.`)) {
      await deleteDoc(doc(db, "shops", s.id));
    }
  }

  return (
    <div>
      <div className="card" style={{ marginBottom: 16 }}>
        <p className="section-title" style={{ marginTop: 0 }}>Customer menu display</p>
        <div className="switch-row">
          <input
            id="qty-toggle"
            type="checkbox"
            checked={settings.showQuantityOnMenu === true}
            onChange={(e) => saveSetting({ showQuantityOnMenu: e.target.checked })}
          />
          <label htmlFor="qty-toggle">
            Show quantity column (250 ml, 1 L…) on the customer menu screen
          </label>
        </div>
        <p className="muted">When off, customers only see item name and price. Quantity is always visible to you in the admin.</p>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <p className="section-title" style={{ marginTop: 0 }}>Shops</p>
        <form onSubmit={addShop} className="row" style={{ marginBottom: 12 }}>
          <input
            className="input"
            style={{ maxWidth: 300 }}
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            placeholder="Shop name, e.g. Main Road Branch"
          />
          <button className="btn">Add shop</button>
        </form>
        <table className="table">
          <thead><tr><th>Shop</th><th></th></tr></thead>
          <tbody>
            {shops.map((s, i) => (
              <tr key={s.id}>
                <td style={{ fontWeight: 600 }}>
                  <div className="row" style={{ gap: 10 }}>
                    {s.logo && <img className="admin-thumb" src={s.logo} alt="logo" />}
                    <span>{s.name} {i === 0 && <span className="badge">default</span>}</span>
                  </div>
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <label className="btn-small" style={{ cursor: "pointer" }}>
                    {s.logo ? "🖼️ Change logo" : "🖼️ Upload logo"}
                    <input type="file" accept="image/*" hidden onChange={(e) => onPickLogo(e, s)} />
                  </label>{" "}
                  {s.logo && <button className="btn-small" onClick={() => removeLogo(s)}>✕ Logo</button>}{" "}
                  <button className="btn-small" onClick={() => renameShop(s)}>Rename</button>{" "}
                  <button className="btn-ghost" onClick={() => removeShop(s)}>Delete</button>
                </td>
              </tr>
            ))}
            {shops.length === 0 && (
              <tr><td colSpan={2} className="muted">No shops yet — the app works as a single shop. Add shops to manage separate menus per shop.</td></tr>
            )}
          </tbody>
        </table>
        <p className="muted" style={{ marginTop: 8 }}>
          Existing items and sales created before shops were added are counted under the first (default) shop.
          The logo appears on that shop&apos;s menu screen. Each shop&apos;s menu screen: <b>/?shop=SHOP_ID</b> — use the &quot;View menu screen&quot; link in the top bar after selecting a shop.
        </p>
      </div>

      <div className="card">
        <p className="section-title" style={{ marginTop: 0 }}>Owner accounts</p>
        <label className="label">Owner email addresses (comma separated). Every other login is a Shopkeeper.</label>
        <div className="row">
          <input className="input" style={{ maxWidth: 480 }} value={owners} onChange={(e) => setOwners(e.target.value)} />
          <button
            className="btn"
            onClick={() => {
              const list = owners.split(",").map((s) => s.trim()).filter(Boolean);
              const me = (userEmail || "").toLowerCase();
              if (!list.map((e) => e.toLowerCase()).includes(me)) {
                if (!confirm("Warning: your own email (" + userEmail + ") is NOT in this list. You will lose owner access. Continue anyway?")) {
                  return;
                }
              }
              saveSetting({ ownerEmails: list });
            }}
          >
            Save
          </button>
          {savedMsg && <span style={{ color: "var(--green)", fontWeight: 700 }}>{savedMsg}</span>}
        </div>
        <p className="muted" style={{ marginTop: 8 }}>
          To create a shopkeeper login: Firebase Console → Authentication → Users → Add user.
          Owners can backdate sales/expenses and change these settings; shopkeepers can only record entries for today.
        </p>
      </div>
    </div>
  );
}

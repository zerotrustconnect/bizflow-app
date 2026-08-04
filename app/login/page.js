"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { signInWithEmailAndPassword } from "firebase/auth";
import { auth } from "@/lib/firebase";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [who, setWho] = useState("owner");

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("as");
    if (p === "owner" || p === "shopkeeper") setWho(p);
  }, []);

  function pickWho(role) {
    setWho(role);
    // Keeps ?as=owner/shopkeeper shareable/refreshable without a full
    // navigation — router.replace() doesn't reload the page.
    router.replace("/login?as=" + role);
  }

  const title = who === "owner" ? "Owner Login" : "Shopkeeper Login";
  const sub =
    who === "owner" ? "Sign in with your owner account" : "Sign in with your shopkeeper account";

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await signInWithEmailAndPassword(auth, email, password);
      router.push("/admin");
    } catch (err) {
      setError("Login failed. Check your email and password.");
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="role-toggle" role="tablist" aria-label="Sign in as">
          <button
            type="button"
            role="tab"
            aria-selected={who === "owner"}
            className={"role-toggle-btn" + (who === "owner" ? " active" : "")}
            onClick={() => pickWho("owner")}
          >
            Owner
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={who === "shopkeeper"}
            className={"role-toggle-btn" + (who === "shopkeeper" ? " active" : "")}
            onClick={() => pickWho("shopkeeper")}
          >
            Shopkeeper
          </button>
        </div>
        <h1>{title}</h1>
        <p className="sub">{sub}</p>
        <form onSubmit={handleSubmit}>
          <div>
            <label className="label">Email</label>
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          </div>
          <div>
            <label className="label">Password</label>
            <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <button className="btn" style={{ width: "100%" }} disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
          {error && <p className="error">{error}</p>}
        </form>
      </div>
    </div>
  );
}

import { NextResponse } from "next/server";
import { adminAuth } from "@/lib/firebaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function superEmails() {
  return (process.env.SUPER_ADMIN_EMAIL || "")
    .split(",")
    .map((e) => e.toLowerCase().trim())
    .filter(Boolean);
}

export async function GET(req) {
  try {
    const authz = req.headers.get("authorization") || "";
    const token = authz.startsWith("Bearer ") ? authz.slice(7) : null;
    if (!token) return NextResponse.json({ superAdmin: false });
    const decoded = await adminAuth().verifyIdToken(token);
    const email = (decoded.email || "").toLowerCase();
    return NextResponse.json({ superAdmin: superEmails().includes(email) });
  } catch {
    return NextResponse.json({ superAdmin: false });
  }
}

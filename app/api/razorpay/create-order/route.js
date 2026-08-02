import { NextResponse } from "next/server";
import { getRazorpay } from "@/lib/razorpay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req) {
  try {
    const { amount, receipt, notes } = await req.json();
    const amt = Number(amount);
    if (!amt || amt <= 0) {
      return NextResponse.json({ error: "Invalid amount" }, { status: 400 });
    }
    const razorpay = getRazorpay();
    const order = await razorpay.orders.create({
      amount: Math.round(amt * 100), // paise
      currency: "INR",
      receipt: receipt ? String(receipt) : undefined,
      notes: notes || {},
    });
    return NextResponse.json({
      id: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: process.env.RAZORPAY_KEY_ID,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e.message || "Could not start online payment" },
      { status: 500 }
    );
  }
}

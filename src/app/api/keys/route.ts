import { NextResponse } from "next/server";
import { authenticatedUser } from "@/lib/supabase-server";
import { deleteQuoteKey, keyProviders, quoteKeyStatus, saveQuoteKey, type KeyProvider } from "@/lib/quote-keys";

export const dynamic = "force-dynamic";
const valid = (value: unknown): value is KeyProvider => typeof value === "string" && keyProviders.includes(value as KeyProvider);

export async function GET(request: Request) {
  try { const user = await authenticatedUser(request); return NextResponse.json({ providers: await quoteKeyStatus(user.id) }); }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load API key settings." }, { status: 401 }); }
}
export async function POST(request: Request) {
  try {
    const user = await authenticatedUser(request);
    const { provider, key } = await request.json();
    if (!valid(provider) || typeof key !== "string" || key.trim().length < 8 || key.length > 300) return NextResponse.json({ error: "Choose a provider and enter its valid API key." }, { status: 400 });
    await saveQuoteKey(user.id, provider, key.trim());
    return NextResponse.json({ ok: true, providers: await quoteKeyStatus(user.id) });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save API key." }, { status: 400 }); }
}
export async function DELETE(request: Request) {
  try {
    const user = await authenticatedUser(request);
    const { provider } = await request.json();
    if (!valid(provider)) return NextResponse.json({ error: "Invalid provider." }, { status: 400 });
    await deleteQuoteKey(user.id, provider);
    return NextResponse.json({ ok: true, providers: await quoteKeyStatus(user.id) });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Could not remove API key." }, { status: 400 }); }
}

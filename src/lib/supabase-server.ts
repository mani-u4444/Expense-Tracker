import "server-only";
import { createClient } from "@supabase/supabase-js";

export function supabaseConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY && (process.env.SUPABASE_DATABASE_URL || process.env.DATABASE_URL));
}

export async function authenticatedUser(request: Request): Promise<{ id: string; email?: string; useJarsPreference?: boolean }> {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  if (!token || !process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) throw new Error("Please sign in to your account first.");
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new Error("Your session has expired. Please sign in again.");
  const meta = (data.user.user_metadata || {}) as Record<string, unknown>;
  const useJarsPreference = typeof meta.use_jars === "boolean" ? meta.use_jars : undefined;
  return { id: data.user.id, email: data.user.email, useJarsPreference };
}

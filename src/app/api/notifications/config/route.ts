import { pushConfigured } from "@/lib/push";

export const dynamic = "force-dynamic";
export async function GET() {
  return Response.json({ available: pushConfigured(), publicKey: pushConfigured() ? process.env.VAPID_PUBLIC_KEY : null, schedule: "08:00 UTC daily" }, { headers: { "Cache-Control": "no-store" } });
}

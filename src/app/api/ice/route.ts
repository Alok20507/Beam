import { authenticate, fail, json } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const me = await authenticate(req);
  if (!me) return fail("Unauthorized", 401);
  const iceServers: { urls: string | string[]; username?: string; credential?: string }[] = [
    {
      urls: [
        "stun:stun.l.google.com:19302",
        "stun:stun1.l.google.com:19302",
        "stun:stun2.l.google.com:19302",
        "stun:stun.cloudflare.com:3478",
      ],
    },
  ];
  const turn = (process.env.TURN_URL || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (turn.length) {
    iceServers.push({
      urls: turn,
      username: process.env.TURN_USERNAME || "",
      credential: process.env.TURN_CREDENTIAL || "",
    });
  }
  return json({ iceServers });
}

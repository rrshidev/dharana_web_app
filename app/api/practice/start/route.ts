import { NextResponse } from "next/server";
import { getActiveSession, startPractice } from "@/lib/api/timer";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let sequenceId: number | undefined;
  try {
    const body = await req.json();
    if (typeof body.sequence_id === "number") sequenceId = body.sequence_id;
  } catch {
    // empty body — start without a sequence
  }

  try {
    const session = await startPractice(sequenceId);
    return NextResponse.json(session);
  } catch {
    // If an active session already exists (e.g. previous start succeeded but UI didn't transition), reuse it.
    try {
      const active = await getActiveSession();
      if (active.active && active.id) {
        return NextResponse.json({ id: active.id, status: "active", started_at: active.started_at ?? null });
      }
    } catch {
      // ignore and return original failure
    }
    return NextResponse.json({ error: "start_failed" }, { status: 400 });
  }
}

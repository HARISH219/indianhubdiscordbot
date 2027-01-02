import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/authz";
import { botApi } from "@/lib/bot-api";
import { prisma } from "@/lib/db";
import { HAS_DATABASE, HAS_BOT_API } from "@/lib/env";

const actionSchema = z.object({
  type: z.enum([
    "warn",
    "ban",
    "kick",
    "mute",
    "unmute",
    "vcmute",
    "vcunmute",
    "unban",
    "tempban",
    "hardban",
    "slowmode",
    "lock",
    "unlock",
    "purge",
  ]),
  targetId: z.string().regex(/^\d{15,25}$/, "Target must be a Discord user ID"),
  targetTag: z.string().max(100).optional(),
  reason: z.string().max(512).optional(),
  duration: z.number().int().positive().max(31_536_000).optional(),
});

export async function GET(
  _req: NextRequest,
  { params }: { params: { guildId: string } }
) {
  try {
    await requirePermission(params.guildId, "moderation", "view");
    if (!HAS_DATABASE) return NextResponse.json({ actions: [], demo: true });

    const actions = await prisma.modAction.findMany({
      where: { guildId: params.guildId },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return NextResponse.json({ actions, demo: false });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: (error as { status?: number }).status ?? 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { guildId: string } }
) {
  try {
    const { user } = await requirePermission(params.guildId, "moderation", "manage");
    const parsed = actionSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid action", detail: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const action = parsed.data;

    // Persist first. The row remains PENDING until the authenticated bot API
    // acknowledges execution, making outages visible instead of reporting a
    // false success to staff.
    const record = HAS_DATABASE
      ? await prisma.modAction.create({
          data: {
            guildId: params.guildId,
            type: action.type,
            targetId: action.targetId,
            targetTag: action.targetTag,
            moderatorId: user.discordId,
            reason: action.reason,
            duration: action.duration,
            status: "PENDING",
            source: "dashboard",
          },
        })
      : null;

    const result = await botApi.runModAction(params.guildId, {
      ...action,
      moderatorId: user.discordId,
      actionId: record?.id,
    });

    const status = result.ok
      ? "EXECUTED"
      : result.pending || !HAS_BOT_API
        ? "PENDING"
        : "FAILED";

    if (record) {
      await prisma.modAction.update({
        where: { id: record.id },
        data: {
          status,
          executedAt: result.ok ? new Date() : null,
          error: status === "FAILED" ? result.error ?? "Bot execution failed" : null,
        },
      });
    }

    const message = result.ok
      ? "Action executed and added to moderation history."
      : status === "PENDING"
        ? "Action recorded and queued. Bot execution is waiting for integration."
        : `Action recorded, but the bot reported: ${result.error ?? "unknown error"}`;

    return NextResponse.json({
      ok: status !== "FAILED",
      actionId: record?.id,
      status,
      executed: result.ok,
      pending: status === "PENDING",
      message,
    });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: (error as { status?: number }).status ?? 500 }
    );
  }
}

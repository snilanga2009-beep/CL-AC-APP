import { NextRequest, NextResponse } from "next/server";
import { handleApiError, requireRoles } from "@/lib/auth";
import {
  BackupPeriod,
  BACKUP_PERIOD_META,
  exportDatabaseBackup,
  previewBackupCounts,
} from "@/lib/backup";

function parsePeriod(raw: string | null): BackupPeriod {
  if (raw && raw in BACKUP_PERIOD_META) {
    return raw as BackupPeriod;
  }
  return "1_MONTH";
}

export async function GET(req: NextRequest) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");
    const sp = req.nextUrl.searchParams;
    const period = parsePeriod(sp.get("period"));
    const preview = sp.get("preview") === "true";

    if (preview) {
      const info = await previewBackupCounts(period);
      return NextResponse.json({ preview: info });
    }

    const bundle = await exportDatabaseBackup(period, actor);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const filename = `cls-db-backup-${period.toLowerCase()}-${stamp}.json`;

    return new NextResponse(JSON.stringify(bundle, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

import { NextRequest, NextResponse } from "next/server";
import { handleApiError, requireRoles } from "@/lib/auth";
import {
  DatabaseBackupBundle,
  restoreDatabaseBackup,
  RestoreMode,
} from "@/lib/backup";

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRoles(req, ["ADMIN"], "office");

    let bundle: DatabaseBackupBundle;
    let mode: RestoreMode = "REPLACE";

    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      const rawMode = String(formData.get("mode") || "REPLACE").toUpperCase();
      mode = rawMode === "MERGE" ? "MERGE" : "REPLACE";

      if (!file || !(file instanceof File)) {
        return NextResponse.json(
          { error: "Please select a .json backup file to restore." },
          { status: 400 }
        );
      }

      const text = await file.text();
      try {
        bundle = JSON.parse(text) as DatabaseBackupBundle;
      } catch {
        return NextResponse.json(
          { error: "Backup file is not valid JSON." },
          { status: 400 }
        );
      }
    } else {
      const body = (await req.json()) as {
        backup?: DatabaseBackupBundle;
        mode?: string;
      };
      if (!body?.backup) {
        return NextResponse.json(
          { error: "Missing backup payload." },
          { status: 400 }
        );
      }
      bundle = body.backup;
      mode = body.mode === "MERGE" ? "MERGE" : "REPLACE";
    }

    const result = await restoreDatabaseBackup(bundle, mode, actor);
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    return handleApiError(err);
  }
}

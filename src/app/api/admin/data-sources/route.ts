import { NextResponse } from "next/server";
import { buildDeviceRows } from "@/lib/admin/devices";
import { NO_STORE, requireAdmin } from "@/lib/admin/guard";
import { getLiveSnapshot } from "@/lib/data";
import { safe } from "@/lib/http";

/** GET: everything the admin "Nguồn dữ liệu" page shows (no secrets: key hashes are never returned). */
export const GET = safe(async () => {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  const { repo, snap } = await getLiveSnapshot();
  const [migration0005, rules, keys, profiles, batches] = await Promise.all([repo.hasDataSourceTables(), repo.listAlertRules(), repo.listIotKeys(), repo.listMappingProfiles(), repo.listImportBatches(50)]);
  return NextResponse.json(
    {
      migration0005,
      devices: buildDeviceRows(snap, rules, keys),
      keys,
      profiles,
      imports: batches.map(({ errors, ...b }) => ({ ...b, errorCount: errors.length })),
    },
    { headers: NO_STORE },
  );
});

import { NextResponse } from "next/server";
import { jsonError, safe } from "@/lib/http";
import { MAX_BODY_BYTES } from "@/lib/ingest/iot";
import { authenticateIngest, ingestIotBody } from "@/lib/ingest/iotPipeline";

/**
 * DECISIONS #8 IoT ingest. Auth: header x-api-key = INGEST_API_KEY or an active per-device key
 * (never a query param). Vendor field names/units are mapped per device (admin > Nguồn dữ liệu).
 */
export const POST = safe(async (req: Request) => {
  const auth = await authenticateIngest(req.headers.get("x-api-key"));
  if ("status" in auth) return NextResponse.json(auth.body, { status: auth.status });
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_BODY_BYTES) return jsonError(413, "PAYLOAD_TOO_LARGE", `Body quá lớn (tối đa ${MAX_BODY_BYTES / 1024} KB).`);
  const out = await ingestIotBody(await req.text(), auth);
  return NextResponse.json(out.body, { status: out.status });
});

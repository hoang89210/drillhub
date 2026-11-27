import { NextResponse } from "next/server";
import { dataSource } from "@/lib/data";

export async function GET() {
  return NextResponse.json({ ok: true, dataSource: dataSource(), time: new Date().toISOString() });
}

import "server-only";
import { NextResponse } from "next/server";

export function jsonError(status: number, error: string, message: string, extra?: Record<string, unknown>, headers?: HeadersInit) {
  return NextResponse.json({ error, message, ...extra }, { status, headers });
}

/** Wrap a route handler: unexpected errors become a generic 500 (no stack/SQL/env in the body). */
export function safe<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof Error && e.name === "DbUnavailableError") {
        // Never fake success when the DB is down (QA PR2 bug 1). Reason is a sanitized code.
        return jsonError(503, "DB_NOT_READY", "Cơ sở dữ liệu chưa sẵn sàng — dữ liệu KHÔNG được ghi. Vui lòng thử lại sau.", undefined, { "retry-after": "30" });
      }
      if (e instanceof Error && e.name === "MigrationPendingError") {
        return jsonError(503, "MIGRATION_PENDING", "Cơ sở dữ liệu chưa áp dụng migration quan trắc (0006) — thao tác này chưa dùng được, dữ liệu KHÔNG được ghi.", undefined, { "retry-after": "300" });
      }
      console.error("[api] unhandled", e instanceof Error ? `${e.name}: ${e.message}` : "unknown");
      return jsonError(500, "INTERNAL", "Lỗi hệ thống, vui lòng thử lại.");
    }
  };
}

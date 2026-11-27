"use client";

/** Shown when a page cannot load its data (e.g. DATA_SOURCE=postgres and the DB is not ready). Never fakes data. */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto mt-24 max-w-lg rounded-xl border border-line bg-panel p-6 text-center">
      <div className="text-lg font-bold text-red-300">Không tải được dữ liệu</div>
      <p className="mt-2 text-sm text-muted">
        Cơ sở dữ liệu có thể chưa sẵn sàng. Hệ thống KHÔNG hiển thị dữ liệu thay thế và KHÔNG ghi gì cho tới khi kết nối lại được.
      </p>
      <button className="btn btn-primary mt-4" onClick={() => reset()}>
        Thử lại
      </button>
    </div>
  );
}

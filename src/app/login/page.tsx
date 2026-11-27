import LoginForm from "./LoginForm";

export default function LoginPage() {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-sm p-6">
        <div className="text-xl font-bold text-sky-300">DrillHub</div>
        <div className="mb-5 text-sm text-muted">Hệ thống báo cáo đội khoan thăm dò</div>
        <LoginForm />
        <p className="mt-4 text-[11px] text-muted">
          Tài khoản demo (admin / manager / viewer @demo) do quản trị cấp. Bản demo dùng DỮ LIỆU GIẢ LẬP.
        </p>
      </div>
    </div>
  );
}

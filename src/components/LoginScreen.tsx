import React, { useEffect, useState } from 'react';
import { AlertCircle, Eye, EyeOff, Lock, LogIn, User } from 'lucide-react';
import civicBannerWebp from '../assets/images/cantho_civic_banner.webp';
import civicBannerJpg from '../assets/images/cantho_civic_banner_1797844139364.jpg';

interface LoginScreenProps {
  schoolYear: string;
  totalWards: number;
  totalSchools: number;
  errorMessage: string;
  lockedUntil: number | null;
  onSubmit: (username: string, password: string, remember: boolean) => void;
  onGoogleSignIn?: () => void;
  googleLoading?: boolean;
  onClearError: () => void;
}

export function LoginScreen({
  schoolYear,
  totalWards,
  totalSchools,
  errorMessage,
  lockedUntil,
  onSubmit,
  onGoogleSignIn,
  googleLoading,
  onClearError,
}: LoginScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [imgFailed, setImgFailed] = useState(false);
  const [remainingSec, setRemainingSec] = useState(0);

  useEffect(() => {
    if (!lockedUntil) {
      setRemainingSec(0);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
      setRemainingSec(left);
    };
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [lockedUntil]);

  const isLocked = remainingSec > 0;

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isLocked) return;
    onSubmit(username, password, remember);
  }

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-[1.08fr_0.92fr] bg-[#F5F8FC] text-[#12263A]">
      {/* Cột trái: Hình ảnh Cần Thơ & thông tin hệ thống (Mobile tải 0 byte ảnh nhờ media="(min-width: 1024px)") */}
      <div className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-[#123B64] p-12 text-white">
        {!imgFailed ? (
          <picture>
            <source media="(min-width: 1024px)" srcSet={civicBannerWebp} type="image/webp" />
            <source media="(min-width: 1024px)" srcSet={civicBannerJpg} type="image/jpeg" />
            <img
              src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="
              alt="Bến Ninh Kiều và cầu Cần Thơ buổi sáng"
              decoding="async"
              fetchPriority="high"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="absolute inset-0 h-full w-full object-cover object-center"
            />
          </picture>
        ) : (
          <div
            className="absolute inset-0 bg-gradient-to-br from-[#0D2B4A] via-[#123B64] to-[#1976D2]"
            aria-hidden="true"
          />
        )}

        {/* Lớp phủ đảm bảo độ tương phản chữ >= 4.5:1 */}
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#0D2B4A]/92 via-[#123B64]/62 to-[#0D2B4A]/55"
          aria-hidden="true"
        />

        {/* Biểu trưng đơn vị */}
        <div className="relative z-10 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-lg bg-[#D5A443]/20 border border-[#D5A443]/55 flex items-center justify-center shrink-0">
            <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" aria-hidden="true">
              <path
                d="M12 3l2.6 5.27 5.82.85-4.21 4.1.99 5.79L12 16.28l-5.2 2.73.99-5.79-4.21-4.1 5.82-.85L12 3z"
                fill="#D5A443"
              />
            </svg>
          </div>
          <div>
            <div className="text-[15px] font-bold tracking-tight leading-snug">
              Hội đồng Đội Thành phố Cần Thơ
            </div>
            <div className="text-[13px] text-white/80">
              Đội Thiếu niên Tiền phong Hồ Chí Minh
            </div>
          </div>
        </div>

        {/* Nội dung chính cột trái */}
        <div className="relative z-10 max-w-lg space-y-5">
          <h1 className="text-[clamp(2rem,3vw,2.65rem)] font-bold leading-[1.15] tracking-tight text-white [text-wrap:balance]">
            Hệ thống Quản lý Công tác Đội Thành phố Cần Thơ
          </h1>
          <p className="text-[15px] leading-relaxed text-white/88 max-w-[50ch]">
            Không gian nhập liệu, theo dõi, kiểm duyệt và tổng hợp báo cáo công tác Đội thống nhất từ cấp Liên đội đến Thành phố.
          </p>
          <div className="pt-4 border-t border-white/25 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-white/85 tabular-nums">
            <span>Năm học {schoolYear}</span>
            <span aria-hidden="true">·</span>
            <span>{totalWards} xã, phường</span>
            <span aria-hidden="true">·</span>
            <span>{totalSchools} Liên đội</span>
            <span aria-hidden="true">·</span>
            <span>08 chỉ số đánh giá</span>
          </div>
        </div>
      </div>

      {/* Cột phải: Biểu mẫu đăng nhập */}
      <main className="flex flex-col justify-center items-center px-6 py-10 sm:px-12 lg:px-16 bg-white">
        <div className="w-full max-w-[400px] space-y-8">
          {/* Nhận diện thương hiệu trên màn hình nhỏ */}
          <div className="lg:hidden flex items-center gap-3 pb-5 border-b border-[#DCE5F0]">
            <div className="w-10 h-10 rounded-lg bg-[#123B64] flex items-center justify-center shrink-0">
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" aria-hidden="true">
                <path
                  d="M12 3l2.6 5.27 5.82.85-4.21 4.1.99 5.79L12 16.28l-5.2 2.73.99-5.79-4.21-4.1 5.82-.85L12 3z"
                  fill="#D5A443"
                />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-[#123B64] leading-tight">
                Công tác Đội TP Cần Thơ
              </div>
              <div className="text-[13px] text-[#475B70] tabular-nums">
                Năm học {schoolYear} · {totalWards} xã, phường · {totalSchools} Liên đội
              </div>
            </div>
          </div>

          {/* Tiêu đề */}
          <div className="space-y-2">
            <h2 className="text-[28px] font-bold tracking-tight text-[#123B64] leading-tight">
              Đăng nhập hệ thống
            </h2>
            <p className="text-[14px] text-[#475B70] leading-relaxed">
              Sử dụng tên tài khoản và mật khẩu đã được cấp để truy cập dữ liệu và nhập báo cáo của đơn vị.
            </p>
          </div>

          {/* Thông báo lỗi / tạm khóa */}
          {(errorMessage || isLocked) && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-3 text-[13px] text-[#991B1B]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#C93B3B]" aria-hidden="true" />
              <span>
                {isLocked
                  ? `Tạm dừng đăng nhập do nhập sai nhiều lần. Vui lòng thử lại sau ${remainingSec} giây.`
                  : errorMessage}
              </span>
            </div>
          )}

          {/* Biểu mẫu */}
          <form onSubmit={handleFormSubmit} className="space-y-5" noValidate>
            <div className="space-y-1.5">
              <label
                htmlFor="login-username"
                className="block text-[14px] font-semibold text-[#12263A]"
              >
                Tên tài khoản hoặc email
              </label>
              <div className="relative">
                <User
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#475B70]"
                  aria-hidden="true"
                />
                <input
                  id="login-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoFocus
                  disabled={isLocked}
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (errorMessage) onClearError();
                  }}
                  placeholder="Ví dụ: nk-thninhkieu"
                  className="w-full h-11 pl-10 pr-3.5 text-[14px] text-[#12263A] placeholder:text-[#576B80] bg-[#F8FAFD] border border-[#DCE5F0] rounded-lg transition-colors focus:bg-white focus:border-[#1976D2] focus:outline-none focus:ring-2 focus:ring-[#1976D2]/20 disabled:opacity-60"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="login-password"
                className="block text-[14px] font-semibold text-[#12263A]"
              >
                Mật khẩu
              </label>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#475B70]"
                  aria-hidden="true"
                />
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  disabled={isLocked}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMessage) onClearError();
                  }}
                  placeholder="Nhập mật khẩu"
                  className="w-full h-11 pl-10 pr-11 text-[14px] text-[#12263A] placeholder:text-[#576B80] bg-[#F8FAFD] border border-[#DCE5F0] rounded-lg transition-colors focus:bg-white focus:border-[#1976D2] focus:outline-none focus:ring-2 focus:ring-[#1976D2]/20 disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-[#475B70] hover:text-[#123B64] hover:bg-[#EAF3FC] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1976D2]"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-0.5">
              <label className="inline-flex items-center gap-2 text-[13px] text-[#475B70] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="w-4 h-4 rounded border-[#C3D2E3] accent-[#123B64] cursor-pointer"
                />
                Ghi nhớ đăng nhập trên trình duyệt này
              </label>
            </div>

            <button
              type="submit"
              disabled={isLocked}
              className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-[#123B64] hover:bg-[#0D2B4A] active:bg-[#091E34] text-white text-[14px] font-semibold transition-colors cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1976D2] focus-visible:ring-offset-2"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              {isLocked ? `Thử lại sau ${remainingSec}s` : 'Đăng nhập'}
            </button>
          </form>

          {onGoogleSignIn && (
            <div className="space-y-3">
              <div className="relative flex items-center justify-center">
                <div className="w-full border-t border-[#DCE5F0]" />
                <span className="absolute bg-white px-3 text-[13px] text-[#475B70]">hoặc</span>
              </div>
              <button
                type="button"
                disabled={Boolean(googleLoading)}
                onClick={onGoogleSignIn}
                className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg border border-[#DCE5F0] bg-white hover:bg-[#F5F8FC] text-[#123B64] text-[14px] font-semibold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                </svg>
                {googleLoading ? 'Đang kết nối Google...' : 'Đăng nhập bằng Google'}
              </button>
            </div>
          )}

          {/* Hướng dẫn ngắn gọn, không lộ mật khẩu */}
          <div className="pt-6 border-t border-[#DCE5F0] space-y-2 text-[13px] text-[#475B70] leading-relaxed">
            <p>
              <strong className="font-semibold text-[#12263A]">Tài khoản Liên đội:</strong>{' '}
              viết liền không dấu theo cấu trúc{' '}
              <span className="font-mono text-[13px] text-[#123B64]">mã-địa-phương-tên-trường</span>{' '}
              (ví dụ: <span className="font-mono text-[13px] text-[#123B64]">nk-thninhkieu</span>).
            </p>
            <p>
              Chỉ khi tài khoản Liên đội đăng nhập mới có quyền điền và cập nhật số liệu của đúng Liên đội mình. Cần hỗ trợ cấp lại mật khẩu, vui lòng liên hệ Hội đồng Đội TP Cần Thơ.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}

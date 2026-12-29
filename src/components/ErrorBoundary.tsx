import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Đã xảy ra lỗi không mong muốn.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('UI ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F5F8FC] p-6">
          <div className="max-w-lg w-full bg-white border border-[#DCE5F0] rounded-xl p-6 space-y-4">
            <h1 className="text-lg font-bold text-[#123B64]">
              Đã xảy ra lỗi kết nối hoặc hiển thị
            </h1>
            <p className="text-sm text-[#475B70]">
              Vui lòng tải lại trang hoặc kiểm tra quyền truy cập Firebase Firestore.
            </p>
            <pre className="text-[13px] font-mono bg-[#F8FAFD] border border-[#DCE5F0] rounded-lg p-3 overflow-auto max-h-40 text-[#991B1B]">
              {this.state.message}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-lg cursor-pointer"
            >
              Tải lại trang
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

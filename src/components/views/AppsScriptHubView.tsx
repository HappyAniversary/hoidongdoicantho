import React, { useState } from 'react';
import { Copy, Download, Play, CheckCircle2, XCircle, Database, Code2, HelpCircle, Server } from 'lucide-react';
import { APPS_SCRIPT_FILES } from '../../data/appsScriptBundle';
import { PENDING_CONFIRMATION_ITEMS } from '../../data/criteriaConfig';
import { API_ENDPOINTS_SPEC, DATABASE_SCHEMA_SPECS } from '../../data/databaseSchemaSpec';
import { runAllAutomatedTests } from '../../services/testSuite';
import { downloadTextFile } from '../../services/exportService';
import { TestCaseResult } from '../../types/schema';

export function AppsScriptHubView({
  onNotify,
}: {
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [section, setSection] = useState<'code' | 'schema' | 'api' | 'tests' | 'pending'>('code');
  const [selectedFile, setSelectedFile] = useState(APPS_SCRIPT_FILES[0].filename);
  const [selectedTable, setSelectedTable] = useState(DATABASE_SCHEMA_SPECS[0].tableName);
  const [testResults, setTestResults] = useState<TestCaseResult[]>(() => runAllAutomatedTests());

  const activeFile = APPS_SCRIPT_FILES.find((f) => f.filename === selectedFile) || APPS_SCRIPT_FILES[0];
  const activeTable = DATABASE_SCHEMA_SPECS.find((t) => t.tableName === selectedTable) || DATABASE_SCHEMA_SPECS[0];

  function copyFile() {
    navigator.clipboard.writeText(activeFile.content).then(() => {
      onNotify('success', `Đã sao chép toàn bộ mã nguồn tệp ${activeFile.filename}.`);
    });
  }

  function downloadAllBundle() {
    const merged = APPS_SCRIPT_FILES.map(
      (f) => `/* =====================================================\n * FILE: ${f.filename}\n * ${f.description}\n * ===================================================== */\n\n${f.content}\n`
    ).join('\n\n');
    downloadTextFile('CanTho_DoiTNTP_2026_2027_AppsScript_FullBundle.txt', merged, 'text/plain;charset=utf-8');
    onNotify('success', `Đã tải trọn bộ ${APPS_SCRIPT_FILES.length} tệp mã nguồn Google Apps Script.`);
  }

  const passedCount = testResults.filter((t) => t.passed).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#123B64]">Kiến trúc, Mã nguồn Google Apps Script & Kiểm thử</h2>
          <p className="text-sm text-[#475B70] mt-1">
            Toàn bộ mã nguồn Backend V8 (.gs), giao diện HTML Service, lược đồ 18 bảng Google Sheets, API, bộ 13 bài kiểm thử và danh sách chờ xác nhận.
          </p>
        </div>
        <button
          onClick={downloadAllBundle}
          className="inline-flex items-center gap-2 px-4 py-2 text-[13px] font-medium text-white bg-[#123B64] hover:bg-[#0D2B4A] rounded-lg cursor-pointer whitespace-nowrap"
        >
          <Download className="w-4 h-4" /> Tải trọn bộ mã nguồn ({APPS_SCRIPT_FILES.length} tệp)
        </button>
      </div>

      {/* Section tabs */}
      <div className="border-b border-[#DCE5F0] flex items-center gap-5 overflow-x-auto">
        {[
          { id: 'code', label: 'Mã nguồn Apps Script', icon: Code2 },
          { id: 'schema', label: 'Cơ sở dữ liệu (18 bảng)', icon: Database },
          { id: 'api', label: 'Danh sách API', icon: Server },
          { id: 'tests', label: `Kiểm thử (${passedCount}/${testResults.length})`, icon: Play },
          { id: 'pending', label: `Chờ xác nhận (${PENDING_CONFIRMATION_ITEMS.length})`, icon: HelpCircle },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setSection(t.id as typeof section)}
              className={`inline-flex items-center gap-1.5 pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                section === t.id
                  ? 'border-[#1976D2] text-[#123B64]'
                  : 'border-transparent text-[#475B70] hover:text-[#123B64]'
              }`}
            >
              <Icon className="w-4 h-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* 1. Apps Script Code Viewer */}
      {section === 'code' && (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-[#DCE5F0] rounded-lg p-3 space-y-1 max-h-[620px] overflow-y-auto">
            {APPS_SCRIPT_FILES.map((f) => (
              <button
                key={f.filename}
                onClick={() => setSelectedFile(f.filename)}
                className={`w-full text-left px-3 py-2 rounded-md text-[13px] transition-colors cursor-pointer ${
                  f.filename === selectedFile
                    ? 'bg-[#EAF3FC] text-[#123B64] font-semibold'
                    : 'text-[#475B70] hover:bg-[#F5F8FC]'
                }`}
              >
                <div className="font-mono">{f.filename}</div>
                <div className="text-xs text-[#576B80] mt-0.5">{f.group}</div>
              </button>
            ))}
          </div>

          <div className="lg:col-span-3 bg-white border border-[#DCE5F0] rounded-lg overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-[#DCE5F0] bg-[#F5F8FC] flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-mono text-sm font-semibold text-[#123B64]">{activeFile.filename}</div>
                <div className="text-[13px] text-[#475B70]">{activeFile.description}</div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={copyFile}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-[#123B64] bg-white border border-[#DCE5F0] hover:bg-[#EAF3FC] rounded-md cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" /> Sao chép
                </button>
                <button
                  onClick={() => downloadTextFile(activeFile.filename, activeFile.content)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-white bg-[#1976D2] hover:bg-[#1565C0] rounded-md cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Tải tệp
                </button>
              </div>
            </div>
            <pre className="p-4 text-[13px] leading-relaxed font-mono bg-[#0D2238] text-[#E6EEF8] overflow-auto max-h-[560px]">
              <code>{activeFile.content}</code>
            </pre>
          </div>
        </div>
      )}

      {/* 2. Database Schema 18 Tables */}
      {section === 'schema' && (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-[#DCE5F0] rounded-lg p-3 space-y-1 max-h-[600px] overflow-y-auto">
            {DATABASE_SCHEMA_SPECS.map((t) => (
              <button
                key={t.tableName}
                onClick={() => setSelectedTable(t.tableName)}
                className={`w-full text-left px-3 py-2 rounded-md text-[13px] cursor-pointer ${
                  t.tableName === selectedTable
                    ? 'bg-[#EAF3FC] text-[#123B64] font-semibold'
                    : 'text-[#475B70] hover:bg-[#F5F8FC]'
                }`}
              >
                <div className="font-mono">{t.tableName}</div>
                <div className="text-xs text-[#576B80] truncate">{t.displayName}</div>
              </button>
            ))}
          </div>

          <div className="lg:col-span-3 bg-white border border-[#DCE5F0] rounded-lg p-5 space-y-4">
            <div className="border-b border-[#EAF0F7] pb-3">
              <div className="font-mono text-base font-bold text-[#123B64]">{activeTable.tableName}</div>
              <div className="text-sm text-[#475B70]">{activeTable.displayName}</div>
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[13px] text-[#475B70]">
                <div><strong className="text-[#123B64]">Khóa chính:</strong> <span className="font-mono">{activeTable.primaryKey}</span></div>
                <div><strong className="text-[#123B64]">Chống trùng:</strong> {activeTable.duplicateRule}</div>
                <div className="sm:col-span-2"><strong className="text-[#123B64]">Bảo mật:</strong> {activeTable.securityNote}</div>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#F5F8FC] text-[#475B70] text-[13px]">
                  <tr>
                    <th className="px-3 py-2 text-left">Tên trường</th>
                    <th className="px-3 py-2 text-left">Kiểu</th>
                    <th className="px-3 py-2 text-left">Khóa / Tham chiếu</th>
                    <th className="px-3 py-2 text-left">Bắt buộc</th>
                    <th className="px-3 py-2 text-left">Kiểm tra & Mô tả</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAF0F7]">
                  {activeTable.fields.map((f) => (
                    <tr key={f.name}>
                      <td className="px-3 py-2 font-mono text-[13px] font-medium text-[#123B64]">{f.name}</td>
                      <td className="px-3 py-2 font-mono text-[13px] text-[#475B70]">{f.type}</td>
                      <td className="px-3 py-2 font-mono text-[13px] text-[#1565C0]">
                        {f.isPK ? 'PK' : f.fkRef ? `FK → ${f.fkRef}` : '—'}
                      </td>
                      <td className="px-3 py-2 text-[13px]">{f.required ? 'Có' : 'Không'}</td>
                      <td className="px-3 py-2 text-[13px] text-[#475B70]">
                        <div>{f.description}</div>
                        <div className="text-xs text-[#576B80] mt-0.5">{f.validation}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. API Endpoints List */}
      {section === 'api' && (
        <div className="bg-white border border-[#DCE5F0] rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-[#F5F8FC] text-[#475B70] text-[13px] font-semibold">
              <tr>
                <th className="px-4 py-3 text-left">Hàm API Backend (Code.gs)</th>
                <th className="px-4 py-3 text-left">Kiểm tra quyền</th>
                <th className="px-4 py-3 text-left">Mô tả nghiệp vụ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAF0F7]">
              {API_ENDPOINTS_SPEC.map((a) => (
                <tr key={a.method}>
                  <td className="px-4 py-3 font-mono text-[13px] text-[#123B64] font-semibold">{a.method}</td>
                  <td className="px-4 py-3 text-[13px] text-[#1B7A56] font-medium whitespace-nowrap">{a.auth}</td>
                  <td className="px-4 py-3 text-sm text-[#475B70]">{a.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 4. Automated Test Suite */}
      {section === 'tests' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#DCE5F0] rounded-lg p-4">
            <div>
              <div className="text-sm font-semibold text-[#123B64]">
                Kết quả kiểm thử tự động: {passedCount} / {testResults.length} kịch bản đạt
              </div>
              <div className="text-[13px] text-[#475B70]">Chạy trên bản sao dữ liệu giả lập cô lập (không ảnh hưởng dữ liệu người dùng).</div>
            </div>
            <button
              onClick={() => {
                const res = runAllAutomatedTests();
                setTestResults(res);
                onNotify('success', `Đã chạy lại ${res.length} bài kiểm thử: ${res.filter((x) => x.passed).length}/${res.length} đạt.`);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium text-white bg-[#1E7E5A] hover:bg-[#166547] rounded-lg cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" /> Chạy lại toàn bộ {testResults.length} test
            </button>
          </div>
          <div className="bg-white border border-[#DCE5F0] rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-[#F5F8FC] text-[#475B70] text-[13px] font-semibold">
                <tr>
                  <th className="px-4 py-3 text-left">Mã</th>
                  <th className="px-4 py-3 text-left">Nhóm / Kịch bản</th>
                  <th className="px-4 py-3 text-left">Kỳ vọng</th>
                  <th className="px-4 py-3 text-left">Thực tế</th>
                  <th className="px-4 py-3 text-right">Kết quả</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAF0F7]">
                {testResults.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-3 font-mono text-[13px] font-semibold text-[#123B64]">{t.id}</td>
                    <td className="px-4 py-3 text-sm">
                      <div className="font-medium text-[#12263A]">{t.title}</div>
                      <div className="text-xs text-[#576B80] mt-0.5">{t.category}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#475B70]">{t.expected}</td>
                    <td className="px-4 py-3 font-mono text-xs text-[#12263A]">{t.actual}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {t.passed ? (
                        <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#1B7A56]">
                          <CheckCircle2 className="w-4 h-4" /> ĐẠT
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#C93B3B]">
                          <XCircle className="w-4 h-4" /> LỖI
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5. Pending Confirmation Checklist */}
      {section === 'pending' && (
        <div className="space-y-3">
          <div className="bg-[#EAF3FC] border border-[#C8DDF3] rounded-lg px-4 py-3 text-[13px] text-[#123B64]">
            Theo nguyên tắc không tự suy diễn quy định chính thức, các nội dung chưa có trong tài liệu đầu vào đều được ghi nhận minh bạch bên dưới để Hội đồng Đội TP Cần Thơ xác nhận trước khi vận hành chính thức.
          </div>
          {PENDING_CONFIRMATION_ITEMS.map((item) => (
            <div key={item.id} className="bg-white border border-[#DCE5F0] rounded-lg p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-[#123B64]">
                  {item.id}. {item.topic}
                </div>
                <span className="text-[13px] font-medium text-[#475B70]">
                  {item.indicator} · Ưu tiên: <strong className={item.priority === 'CAO' ? 'text-[#C93B3B]' : 'text-[#B45309]'}>{item.priority}</strong>
                </span>
              </div>
              <div className="text-[13px] text-[#475B70] leading-relaxed">
                <strong className="text-[#12263A]">Cách hệ thống đang xử lý:</strong> {item.currentHandling}
              </div>
              <div className="text-[13px] text-[#123B64] bg-[#F5F8FC] p-3 rounded-md border border-[#E6EDF5] leading-relaxed">
                <strong>Câu hỏi cần Hội đồng Đội TP xác nhận:</strong> {item.questionForCouncil}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

import type { Table, Paragraph } from 'docx';
import { ScoringRunRecord } from '../types/schema';
import { StructuredReportData } from './reportService';

function triggerDownloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function triggerDownload(content: string, filename: string, mimeType: string): void {
  triggerDownloadBlob(new Blob([content], { type: mimeType }), filename);
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  triggerDownload(content, filename, mime);
}

export function exportCsv(filename: string, headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): void {
  const neutralizeFormula = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
  const escape = (val: unknown) => {
    const str = neutralizeFormula(String(val ?? ''));
    if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\r\n');
  triggerDownload('\uFEFF' + csv, filename.endsWith('.csv') ? filename : `${filename}.csv`, 'text/csv;charset=utf-8');
}

export function exportExcelSpreadsheetML(
  filename: string,
  title: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): void {
  const escXml = (s: unknown) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const xmlRows = [
    `<Row><Cell ss:MergeAcross="${Math.max(0, headers.length - 1)}" ss:StyleID="Title"><Data ss:Type="String">${escXml(title)}</Data></Cell></Row>`,
    `<Row>${headers.map((h) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${escXml(h)}</Data></Cell>`).join('')}</Row>`,
    ...rows.map(
      (r) =>
        `<Row>${r
          .map((cell) => {
            const isNum = typeof cell === 'number' && Number.isFinite(cell);
            return `<Cell><Data ss:Type="${isNum ? 'Number' : 'String'}">${escXml(cell)}</Data></Cell>`;
          })
          .join('')}</Row>`
    ),
  ].join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Title"><Font ss:Bold="1" ss:Size="13" ss:Color="#123B64"/></Style>
  <Style ss:ID="Header"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#123B64" ss:Pattern="Solid"/></Style>
 </Styles>
 <Worksheet ss:Name="BaoCao">
  <Table>
   ${xmlRows}
  </Table>
 </Worksheet>
</Workbook>`;

  triggerDownload(xml, filename.endsWith('.xls') ? filename : `${filename}.xls`, 'application/vnd.ms-excel;charset=utf-8');
}

export function exportWordDocument(filename: string, htmlBody: string): void {
  const safeTitle = filename
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const doc = `<!doctype html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
<head>
<meta charset="utf-8" />
<title>${safeTitle}</title>
<style>
  body { font-family: "Times New Roman", serif; font-size: 13pt; line-height: 1.5; color: #000; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0; }
  th, td { border: 1px solid #444; padding: 6px 8px; text-align: left; }
  th { background: #EAF3FC; }
  h1, h2, h3 { color: #123B64; }
  .center { text-align: center; }
  .right { text-align: right; }
</style>
</head>
<body>${htmlBody}</body>
</html>`;
  triggerDownload('\uFEFF' + doc, filename.endsWith('.doc') ? filename : `${filename}.doc`, 'application/msword;charset=utf-8');
}

export function exportScoringToExcel(score: ScoringRunRecord): void {
  const headers = [
    'Mã tiêu chí',
    'Tên tiêu chí',
    'Điểm tối đa',
    'Tử số',
    'Mẫu số',
    'Tỷ lệ (%)',
    'Ngưỡng đạt tối đa (%)',
    'Điểm thực tế',
    'Trạng thái dữ liệu',
    'Trạng thái xác nhận',
    'Ghi chú / Lý do loại trừ',
  ];
  const rows: Array<Array<string | number | null>> = [];
  score.indicators.forEach((ind) => {
    rows.push([
      `CHỈ SỐ ${ind.indicatorCode}`,
      ind.indicatorName,
      ind.maxPoints,
      null,
      null,
      null,
      null,
      ind.achievedPoints,
      `Áp dụng: ${ind.applicableMaxPoints}`,
      ind.hasPendingSpec ? 'Chờ xác nhận' : 'Đã chốt',
      ind.hasMissingData ? 'Có tiêu chí chưa đủ dữ liệu' : '',
    ]);
    ind.criteria.forEach((c) => {
      rows.push([
        c.code,
        c.name,
        c.maxPoints,
        c.numerator,
        c.denominator,
        c.ratioPercent,
        c.thresholdForMaxPoints,
        c.actualScore,
        c.dataStatus,
        c.confirmationStatus,
        c.exclusionReason || c.note || '',
      ]);
    });
  });
  rows.push([
    'TỔNG',
    `Điểm cuối cùng (quy đổi thang 100, làm tròn 1 chữ số thập phân) - ${score.mode}`,
    score.totalApplicableMaxPoints,
    null,
    null,
    null,
    null,
    score.finalScore100,
    `Đạt: ${score.totalAchievedPoints}/${score.totalApplicableMaxPoints}`,
    `Loại trừ N/A: ${score.excludedCriteriaCount}`,
    score.note || '',
  ]);
  exportExcelSpreadsheetML(
    `BangDiem_08ChiSo_${score.phamVi}_${score.schoolYear}.xls`,
    `BẢNG ĐIỂM 08 CHỈ SỐ CÔNG TÁC ĐỘI TP CẦN THƠ NĂM HỌC ${score.schoolYear}`,
    headers,
    rows
  );
}

function sanitizeFilePart(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
}

const DATA_STATUS_VI: Record<string, string> = {
  HAS_DATA: 'Có dữ liệu',
  ZERO_EXECUTION: 'Không thực hiện (0đ)',
  NO_DATA: 'Chưa nhập dữ liệu',
  NA_PENDING_CONFIRMATION: 'Mẫu số 0 — Chờ TP',
  NA_CONFIRMED: 'Loại trừ N/A (II.5)',
};

/**
 * Xuất báo cáo chuẩn định dạng Excel OOXML (.xlsx) gồm nhiều trang tính bằng SheetJS.
 */
export async function exportStructuredReportToXlsx(
  report: StructuredReportData,
  customNarrative?: string
): Promise<string> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  // Sheet 1: Tổng quan & Số liệu thực tế
  const overviewAoa: Array<Array<string | number>> = [
    [report.organizationHeader],
    [report.title],
    [`Năm học: ${report.schoolYear}`, `Phạm vi: ${report.scopeLabel}`, `Chế độ: ${report.modeLabel}`],
    [`Điểm quy đổi thang 100: ${report.score.finalScore100.toFixed(1)}`, `Điểm đạt / Áp dụng: ${report.score.totalAchievedPoints.toFixed(2)} / ${report.score.totalApplicableMaxPoints}`, `Đã loại trừ N/A: ${report.score.excludedMaxPoints ?? 100 - report.score.totalApplicableMaxPoints}`],
    ['Lưu ý', 'Hệ thống không tự gán ngưỡng xếp loại thi đua; tiêu chí 2.3 (PC-07) đang chờ văn bản gốc.'],
    [],
    ['Mã', 'Chỉ tiêu thống kê', 'Kết quả', 'Mẫu số', 'Tỷ lệ (%)', 'Đơn vị tính', 'Ghi chú'],
    ...report.metrics.map((m) => [
      m.code,
      m.label,
      m.value ?? 'Chưa cập nhật',
      m.denominator ?? '',
      m.ratioPercent ?? '',
      m.unit,
      m.statusNote,
    ]),
  ];
  const ws1 = XLSX.utils.aoa_to_sheet(overviewAoa);
  ws1['!cols'] = [{ wch: 10 }, { wch: 44 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 36 }];
  XLSX.utils.book_append_sheet(wb, ws1, '1_TongQuan');

  // Sheet 2: Kết quả 08 chỉ số
  const indAoa: Array<Array<string | number>> = [
    ['Mã CS', 'Tên chỉ số', 'Điểm đạt', 'Tối đa áp dụng', 'Tối đa gốc', 'Tỷ lệ hoàn thành (%)', 'Tình trạng dữ liệu'],
    ...report.score.indicators.map((ind) => [
      `CS ${ind.indicatorCode}`,
      ind.indicatorName,
      ind.achievedPoints,
      ind.applicableMaxPoints,
      ind.maxPoints,
      ind.applicableMaxPoints > 0 ? Math.round((ind.achievedPoints / ind.applicableMaxPoints) * 1000) / 10 : 0,
      ind.hasMissingData ? 'Chưa đủ căn cứ đánh giá' : 'Đủ dữ liệu tổng hợp',
    ]),
    [
      'TỔNG',
      'Điểm quy đổi thang 100 (làm tròn 1 chữ số thập phân)',
      report.score.finalScore100,
      report.score.totalApplicableMaxPoints,
      100,
      report.score.finalScore100,
      report.coThieuDuLieu ? 'Còn tiêu chí chưa đủ dữ liệu' : 'Đủ dữ liệu',
    ],
  ];
  const ws2 = XLSX.utils.aoa_to_sheet(indAoa);
  ws2['!cols'] = [{ wch: 10 }, { wch: 48 }, { wch: 12 }, { wch: 16 }, { wch: 12 }, { wch: 20 }, { wch: 26 }];
  XLSX.utils.book_append_sheet(wb, ws2, '2_08ChiSo');

  // Sheet 3: Chi tiết 22 tiêu chí
  const critAoa: Array<Array<string | number | null>> = [
    ['Mã', 'Chỉ số', 'Tên tiêu chí', 'Tử số', 'Mẫu số', 'Tỷ lệ (%)', 'Ngưỡng tối đa (%)', 'Điểm đạt', 'Tối đa', 'Trạng thái', 'Giải thích Mục II.5'],
    ...report.score.indicators.flatMap((ind) =>
      ind.criteria.map((c) => [
        c.code,
        `CS ${ind.indicatorCode}`,
        c.name,
        c.numerator,
        c.denominator,
        c.ratioPercent,
        c.thresholdForMaxPoints,
        c.actualScore,
        c.maxPoints,
        DATA_STATUS_VI[c.dataStatus] || c.dataStatus,
        c.explanation?.ii5RuleMessage || c.note || '',
      ])
    ),
  ];
  const ws3 = XLSX.utils.aoa_to_sheet(critAoa);
  ws3['!cols'] = [{ wch: 8 }, { wch: 8 }, { wch: 46 }, { wch: 10 }, { wch: 10 }, { wch: 11 }, { wch: 16 }, { wch: 10 }, { wch: 8 }, { wch: 24 }, { wch: 44 }];
  XLSX.utils.book_append_sheet(wb, ws3, '3_ChiTiet22TieuChi');

  // Sheet 4: So sánh đơn vị trực thuộc (nếu có)
  if (report.childComparison.length > 0) {
    const cmpAoa: Array<Array<string | number>> = [
      ['STT', 'Mã đơn vị', report.phamVi === 'THANH_PHO' ? 'Xã / Phường' : 'Liên đội', 'Tổng thiếu nhi', 'Điểm đạt', 'Áp dụng', 'Quy đổi thang 100', 'Thiếu / Chờ N/A', 'Không TH (0đ)', 'Ghi chú'],
      ...report.childComparison.map((r, idx) => [
        idx + 1,
        r.unitCode,
        r.unitName,
        r.childrenCount,
        r.achievedPoints,
        r.applicableMaxPoints,
        r.finalScore100,
        r.noDataCount,
        r.zeroExecutionCount,
        r.dataNote,
      ]),
    ];
    const ws4 = XLSX.utils.aoa_to_sheet(cmpAoa);
    ws4['!cols'] = [{ wch: 6 }, { wch: 14 }, { wch: 36 }, { wch: 15 }, { wch: 12 }, { wch: 10 }, { wch: 18 }, { wch: 16 }, { wch: 14 }, { wch: 28 }];
    XLSX.utils.book_append_sheet(wb, ws4, '4_SoSanhDonVi');
  }

  // Sheet 5: Nội dung hành chính
  const narrAoa: Array<Array<string>> = [
    ['Mục', 'Nội dung'],
    ['Mở đầu', report.sections.opening],
    ...report.sections.strengths.map((s) => ['Ưu điểm', s]),
    ...report.sections.limitations.map((s) => ['Hạn chế', s]),
    ...report.sections.difficulties.map((s) => ['Khó khăn', s]),
    ...report.sections.recommendations.map((s) => ['Kiến nghị', s]),
    ...report.sections.directions.map((s) => ['Phương hướng', s]),
  ];
  if (customNarrative && customNarrative.trim()) {
    narrAoa.push(['Ghi chú bổ sung', customNarrative.trim()]);
  }
  const ws5 = XLSX.utils.aoa_to_sheet(narrAoa);
  ws5['!cols'] = [{ wch: 18 }, { wch: 100 }];
  XLSX.utils.book_append_sheet(wb, ws5, '5_NoiDungBaoCao');

  const outBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const filename = `BaoCao_${report.reportType}_${sanitizeFilePart(report.scopeLabel)}_${report.schoolYear}.xlsx`;
  triggerDownloadBlob(
    new Blob([outBuf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    filename
  );
  return filename;
}

/**
 * Xuất báo cáo chuẩn định dạng Word OOXML (.docx) tương thích hoàn toàn Microsoft Word & Google Docs.
 */
export async function exportStructuredReportToDocx(
  report: StructuredReportData,
  customNarrative?: string
): Promise<string> {
  const {
    AlignmentType,
    BorderStyle,
    Document,
    HeadingLevel,
    Packer,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = await import('docx');

  const makeDocxHeaderCell = (
    text: string,
    widthPct: number,
    align: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.LEFT
  ) =>
    new TableCell({
      width: { size: widthPct, type: WidthType.PERCENTAGE },
      shading: { type: ShadingType.CLEAR, fill: '123B64', color: 'auto' },
      children: [
        new Paragraph({
          alignment: align,
          spacing: { before: 40, after: 40 },
          children: [new TextRun({ text, bold: true, color: 'FFFFFF', font: 'Times New Roman', size: 22 })],
        }),
      ],
    });

  const makeDocxCell = (
    text: string,
    widthPct: number,
    align: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.LEFT,
    bold = false
  ) =>
    new TableCell({
      width: { size: widthPct, type: WidthType.PERCENTAGE },
      children: [
        new Paragraph({
          alignment: align,
          spacing: { before: 30, after: 30 },
          children: [new TextRun({ text, bold, font: 'Times New Roman', size: 22 })],
        }),
      ],
    });

  const borderNone = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const dateObj = new Date(report.generatedAt);
  const dateLine = `Cần Thơ, ngày ${dateObj.getDate()} tháng ${dateObj.getMonth() + 1} năm ${dateObj.getFullYear()}`;

  const children: Array<Paragraph | Table> = [
    // Quốc hiệu & Tên cơ quan ban hành
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: borderNone,
        bottom: borderNone,
        left: borderNone,
        right: borderNone,
        insideHorizontal: borderNone,
        insideVertical: borderNone,
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 48, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [new TextRun({ text: report.upperOrganizationHeader, font: 'Times New Roman', size: 24 })],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [new TextRun({ text: report.organizationHeader, bold: true, font: 'Times New Roman', size: 24 })],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 40 },
                  children: [new TextRun({ text: '***', font: 'Times New Roman', size: 22 })],
                }),
              ],
            }),
            new TableCell({
              width: { size: 52, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [new TextRun({ text: 'ĐỘI TNTP HỒ CHÍ MINH', bold: true, font: 'Times New Roman', size: 24 })],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 60 },
                  children: [new TextRun({ text: dateLine, italics: true, font: 'Times New Roman', size: 24 })],
                }),
              ],
            }),
          ],
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 240, after: 60 },
      children: [new TextRun({ text: report.title, bold: true, color: '123B64', font: 'Times New Roman', size: 30 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 180 },
      children: [
        new TextRun({
          text: `Năm học ${report.schoolYear} · Chế độ: ${report.modeLabel}`,
          italics: true,
          font: 'Times New Roman',
          size: 22,
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 120 },
      children: [
        new TextRun({ text: 'Kính gửi: ', bold: true, font: 'Times New Roman', size: 24 }),
        new TextRun({ text: report.recipientLine, font: 'Times New Roman', size: 24 }),
      ],
    }),
    new Paragraph({
      spacing: { after: 160 },
      alignment: AlignmentType.JUSTIFIED,
      children: [new TextRun({ text: report.sections.opening, font: 'Times New Roman', size: 24 })],
    }),

    // Section I
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 160, after: 80 },
      children: [new TextRun({ text: 'I. BẢNG THỐNG KÊ SỐ LIỆU TỔ CHỨC VÀ HOẠT ĐỘNG', bold: true, color: '123B64', font: 'Times New Roman', size: 26 })],
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            makeDocxHeaderCell('Mã', 10),
            makeDocxHeaderCell('Chỉ tiêu thống kê', 42),
            makeDocxHeaderCell('Kết quả / Mẫu số', 20, AlignmentType.RIGHT),
            makeDocxHeaderCell('Tỷ lệ', 10, AlignmentType.RIGHT),
            makeDocxHeaderCell('Ghi chú', 18),
          ],
        }),
        ...report.metrics.map(
          (m) =>
            new TableRow({
              children: [
                makeDocxCell(m.code, 10),
                makeDocxCell(m.label, 42),
                makeDocxCell(
                  m.value !== null
                    ? m.denominator !== null && m.denominator !== undefined
                      ? `${m.value.toLocaleString('vi-VN')} / ${m.denominator.toLocaleString('vi-VN')}`
                      : m.value.toLocaleString('vi-VN')
                    : 'Chưa cập nhật',
                  20,
                  AlignmentType.RIGHT
                ),
                makeDocxCell(m.ratioPercent !== null && m.ratioPercent !== undefined ? `${m.ratioPercent}%` : '—', 10, AlignmentType.RIGHT),
                makeDocxCell(m.statusNote, 18),
              ],
            })
        ),
      ],
    }),

    // Section II
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 220, after: 80 },
      children: [new TextRun({ text: 'II. KẾT QUẢ THỰC HIỆN 08 CHỈ SỐ ĐÁNH GIÁ (1.1 – 8.3)', bold: true, color: '123B64', font: 'Times New Roman', size: 26 })],
    }),
    new Paragraph({
      spacing: { after: 100 },
      children: [
        new TextRun({
          text: `Điểm quy đổi thang 100: ${report.score.finalScore100.toFixed(1)} điểm (${report.score.totalAchievedPoints.toFixed(2)} / ${report.score.totalApplicableMaxPoints} điểm áp dụng). `,
          bold: true,
          font: 'Times New Roman',
          size: 24,
        }),
        new TextRun({
          text: report.score.ii5Summary || '',
          italics: true,
          font: 'Times New Roman',
          size: 22,
        }),
      ],
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            makeDocxHeaderCell('CS', 8, AlignmentType.CENTER),
            makeDocxHeaderCell('Tên chỉ số đánh giá', 48),
            makeDocxHeaderCell('Điểm đạt', 12, AlignmentType.RIGHT),
            makeDocxHeaderCell('Áp dụng', 12, AlignmentType.RIGHT),
            makeDocxHeaderCell('Tình trạng dữ liệu', 20),
          ],
        }),
        ...report.score.indicators.map(
          (ind) =>
            new TableRow({
              children: [
                makeDocxCell(ind.indicatorCode, 8, AlignmentType.CENTER, true),
                makeDocxCell(ind.indicatorName, 48),
                makeDocxCell(ind.achievedPoints.toFixed(2), 12, AlignmentType.RIGHT),
                makeDocxCell(String(ind.applicableMaxPoints), 12, AlignmentType.RIGHT),
                makeDocxCell(ind.hasMissingData ? 'Chưa đủ căn cứ' : 'Đủ dữ liệu', 20),
              ],
            })
        ),
        new TableRow({
          children: [
            makeDocxCell('Σ', 8, AlignmentType.CENTER, true),
            makeDocxCell('TỔNG ĐIỂM QUY ĐỔI THANG 100 (làm tròn 1 số lẻ)', 48, AlignmentType.LEFT, true),
            makeDocxCell(report.score.finalScore100.toFixed(1), 12, AlignmentType.RIGHT, true),
            makeDocxCell(String(report.score.totalApplicableMaxPoints), 12, AlignmentType.RIGHT, true),
            makeDocxCell('Chưa gán xếp loại', 20, AlignmentType.LEFT, true),
          ],
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 80, after: 140 },
      children: [
        new TextRun({
          text: 'Lưu ý: Chưa có văn bản gốc để xác minh tiêu chí 2.3 (mã PC-07); hệ thống không tự suy diễn và giữ nguyên tổng 10 điểm của Chỉ số 2. Không tự động miễn điểm vì thiếu dữ liệu.',
          italics: true,
          font: 'Times New Roman',
          size: 21,
        }),
      ],
    }),
  ];

  // Optional child unit comparison table
  if (report.childComparison.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_3,
        spacing: { before: 120, after: 80 },
        children: [
          new TextRun({
            text: report.phamVi === 'THANH_PHO' ? 'Bảng tổng hợp theo đơn vị xã, phường' : 'Bảng tổng hợp theo Liên đội trực thuộc',
            bold: true,
            color: '123B64',
            font: 'Times New Roman',
            size: 24,
          }),
        ],
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              makeDocxHeaderCell('STT', 7, AlignmentType.CENTER),
              makeDocxHeaderCell(report.phamVi === 'THANH_PHO' ? 'Xã / Phường' : 'Liên đội', 39),
              makeDocxHeaderCell('Thiếu nhi', 13, AlignmentType.RIGHT),
              makeDocxHeaderCell('Điểm đạt', 13, AlignmentType.RIGHT),
              makeDocxHeaderCell('Thang 100', 12, AlignmentType.RIGHT),
              makeDocxHeaderCell('Ghi chú', 16),
            ],
          }),
          ...report.childComparison.map(
            (r, idx) =>
              new TableRow({
                children: [
                  makeDocxCell(String(idx + 1), 7, AlignmentType.CENTER),
                  makeDocxCell(r.unitName, 39),
                  makeDocxCell(r.childrenCount.toLocaleString('vi-VN'), 13, AlignmentType.RIGHT),
                  makeDocxCell(`${r.achievedPoints.toFixed(2)}/${r.applicableMaxPoints}`, 13, AlignmentType.RIGHT),
                  makeDocxCell(r.finalScore100.toFixed(1), 12, AlignmentType.RIGHT, true),
                  makeDocxCell(r.dataNote, 16),
                ],
              })
          ),
        ],
      })
    );
  }

  const sectionSpecs: Array<{ heading: string; items: string[] }> = [
    { heading: 'III. ƯU ĐIỂM', items: report.sections.strengths },
    { heading: 'IV. HẠN CHẾ, TỒN TẠI', items: report.sections.limitations },
    { heading: 'V. KHÓ KHĂN, VƯỚNG MẮC', items: report.sections.difficulties },
    { heading: 'VI. KIẾN NGHỊ, ĐỀ XUẤT', items: report.sections.recommendations },
    { heading: 'VII. PHƯƠNG HƯỚNG, NHIỆM VỤ TRỌNG TÂM THỜI GIAN TỚI', items: report.sections.directions },
  ];

  sectionSpecs.forEach((sec) => {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 180, after: 60 },
        children: [new TextRun({ text: sec.heading, bold: true, color: '123B64', font: 'Times New Roman', size: 26 })],
      })
    );
    sec.items.forEach((item) => {
      children.push(
        new Paragraph({
          spacing: { after: 60 },
          alignment: AlignmentType.JUSTIFIED,
          children: [new TextRun({ text: `• ${item}`, font: 'Times New Roman', size: 24 })],
        })
      );
    });
  });

  if (customNarrative && customNarrative.trim()) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 180, after: 60 },
        children: [new TextRun({ text: 'VIII. THUYẾT MINH BỔ SUNG CỦA ĐƠN VỊ', bold: true, color: '123B64', font: 'Times New Roman', size: 26 })],
      }),
      ...customNarrative
        .trim()
        .split(/\r?\n/)
        .map(
          (line) =>
            new Paragraph({
              spacing: { after: 60 },
              alignment: AlignmentType.JUSTIFIED,
              children: [new TextRun({ text: line, font: 'Times New Roman', size: 24 })],
            })
        )
    );
  }

  // Signature block
  children.push(
    new Paragraph({ spacing: { before: 240 }, text: '' }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: borderNone,
        bottom: borderNone,
        left: borderNone,
        right: borderNone,
        insideHorizontal: borderNone,
        insideVertical: borderNone,
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 48, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({ children: [new TextRun({ text: 'Nơi nhận:', bold: true, italics: true, font: 'Times New Roman', size: 22 })] }),
                new Paragraph({ children: [new TextRun({ text: '- Như trên;', font: 'Times New Roman', size: 21 })] }),
                new Paragraph({ children: [new TextRun({ text: '- Lưu: VP, hồ sơ hệ thống.', font: 'Times New Roman', size: 21 })] }),
              ],
            }),
            new TableCell({
              width: { size: 52, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [new TextRun({ text: report.signerTitle, bold: true, font: 'Times New Roman', size: 23 })],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 40, after: 480 },
                  children: [new TextRun({ text: '(Ký tên, đóng dấu)', italics: true, font: 'Times New Roman', size: 21 })],
                }),
              ],
            }),
          ],
        }),
      ],
    })
  );

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 900, right: 900, bottom: 900, left: 1134 },
          },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const filename = `BaoCao_${report.reportType}_${sanitizeFilePart(report.scopeLabel)}_${report.schoolYear}.docx`;
  triggerDownloadBlob(blob, filename);
  return filename;
}

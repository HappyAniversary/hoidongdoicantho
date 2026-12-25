import { DatabaseState, DonVi, LienDoi } from '../types/schema';
import { createInitialSeedData } from './seedData';
import { OWNER_SUPER_ADMIN_EMAIL } from '../services/authService';
import { ensureCityAdminAccounts, ensureSchoolAccounts, ensureWardAccounts } from '../services/schoolAccounts';

export const OFFICIAL_WARD_TARGET = 103;
export const OFFICIAL_SCHOOL_TARGET = 239;

export interface OfficialDirectoryEntry {
  tenDonVi: string;
  loaiDonVi: 'PHUONG' | 'XA';
  tenLienDoi: string;
  tenTruong: string;
  capHoc: 'TIEU_HOC' | 'THCS' | 'LIEN_CAP';
  highlighted: boolean;
}

/**
 * DANH MỤC CHÍNH THỨC 103 XÃ, PHƯỜNG (31 PHƯỜNG, 72 XÃ) & 239 LIÊN ĐỘI TP CẦN THƠ
 * Trích xuất nguyên gốc từ tệp đính kèm THONG_KE_LIEN_DOI_fa1d0e3b.pdf (8 trang).
 * Ghi chú chuẩn hóa nhẹ lỗi đánh máy rõ ràng trong PDF gốc:
 *  - "Trường THCS Thốt Nốt." -> bỏ dấu chấm thừa cuối dòng
 *  - "Trường THCS Lê Qúy Đôn" -> "Trường THCS Lê Quý Đôn"
 *  - "Trường TH Tan Phước Hưng" -> "Trường TH Tân Phước Hưng"
 *  - "Trường THCS Kế Sách" (ô trái trống) -> gán trực thuộc "Xã Kế Sách" ngay phía trên
 *  - Không tự bịa số liệu học sinh, đội viên, GV TPT hoặc điểm thi đua.
 */
export const OFFICIAL_DIRECTORY_ENTRIES: OfficialDirectoryEntry[] = [
  { tenDonVi: "Phường An Bình", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Trần Ngọc Quế", tenTruong: "Trường THCS Trần Ngọc Quế", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường An Bình", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường Tiểu học Đinh Bộ Lĩnh", tenTruong: "Trường Tiểu học Đinh Bộ Lĩnh", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Bình Thủy", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Bình Thủy", tenTruong: "Trường THCS Bình Thủy", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Bình Thủy", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường Tiểu học Bình Thủy", tenTruong: "Trường Tiểu học Bình Thủy", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Cái Khế", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội THCS Cái Khế", tenTruong: "THCS Cái Khế", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Cái Khế", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Tiểu học Cái Khế", tenTruong: "Tiểu học Cái Khế", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Cái Răng", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Cái Răng", tenTruong: "Trường THCS Cái Răng", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Cái Răng", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường Tiểu học Cái Răng", tenTruong: "Trường Tiểu học Cái Răng", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Đại Thành", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Đại Thành", tenTruong: "Trường THCS Đại Thành", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Đại Thành", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường Tiểu học Đại Thành", tenTruong: "Trường Tiểu học Đại Thành", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Hưng Phú", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Hưng Phú", tenTruong: "Trường THCS Hưng Phú", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Hưng Phú", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường TH Hưng Phú", tenTruong: "Trường TH Hưng Phú", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Khánh Hòa", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường TH Khánh Hòa", tenTruong: "Trường TH Khánh Hòa", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Khánh Hòa", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Khánh Hòa", tenTruong: "Trường THCS Khánh Hòa", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Long Bình", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường TH Long Bình", tenTruong: "Trường TH Long Bình", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Long Bình", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS và THPT Long Mỹ", tenTruong: "Trường THCS và THPT Long Mỹ", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Phường Long Mỹ", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Long Mỹ", tenTruong: "Trường THCS Long Mỹ", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Long Mỹ", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường Tiểu học Long Mỹ", tenTruong: "Trường Tiểu học Long Mỹ", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Long Phú 1", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường TH Long Phú 1", tenTruong: "Trường TH Long Phú 1", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Long Phú 1", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Long Phú 1", tenTruong: "Trường THCS Long Phú 1", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Long Tuyền", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Long Tuyền", tenTruong: "Trường THCS Long Tuyền", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Long Tuyền", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường Tiểu học Long Tuyền", tenTruong: "Trường Tiểu học Long Tuyền", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Mỹ Quới", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường TH Mỹ Quới", tenTruong: "Trường TH Mỹ Quới", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Mỹ Quới", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Mỹ Quới", tenTruong: "Trường THCS Mỹ Quới", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Mỹ Xuyên", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội THCS Mỹ Xuyên", tenTruong: "THCS Mỹ Xuyên", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Mỹ Xuyên", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Tiểu học Mỹ Xuyên", tenTruong: "Tiểu học Mỹ Xuyên", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Mỹ Xuyên", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường Phổ thông Dân tộc Nội trú Mỹ Xuyên", tenTruong: "Trường Phổ thông Dân tộc Nội trú Mỹ Xuyên", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Mỹ Xuyên", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường Tiểu học và Trung học cơ sở Thực hành Sư phạm", tenTruong: "Trường Tiểu học và Trung học cơ sở Thực hành Sư phạm", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Phường Ngã Bảy", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Ngã Bảy", tenTruong: "Trường THCS Ngã Bảy", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Ngã Bảy", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường Tiểu học Ngã Bảy", tenTruong: "Trường Tiểu học Ngã Bảy", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Ngã Năm", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường TH Ngã Năm", tenTruong: "Trường TH Ngã Năm", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Ngã Năm", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường TH&THCS Ngã Năm", tenTruong: "Trường TH&THCS Ngã Năm", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Phường Ngã Năm", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS và THPT Ngã Năm", tenTruong: "Trường THCS và THPT Ngã Năm", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Phường Ninh Kiều", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội THCS Ninh Kiều", tenTruong: "Liên đội THCS Ninh Kiều", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Ninh Kiều", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Tiểu học Ninh Kiều", tenTruong: "Liên đội Tiểu học Ninh Kiều", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Ô Môn", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường Phổ thông Dân tộc Nội trú THCS và THPT TPCT", tenTruong: "Trường Phổ thông Dân tộc Nội trú THCS và THPT TPCT", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Phường Ô Môn", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Châu Văn Liêm", tenTruong: "Trường THCS Châu Văn Liêm", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Ô Môn", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS và THPT Thới Thạnh", tenTruong: "Trường THCS và THPT Thới Thạnh", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Phường Ô Môn", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường Tiểu học Trần Hưng Đạo", tenTruong: "Trường Tiểu học Trần Hưng Đạo", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Phú Lợi", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường TH Phú Lợi", tenTruong: "Trường TH Phú Lợi", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Phú Lợi", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Phú Lợi", tenTruong: "Trường THCS Phú Lợi", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Phước Thới", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội THCS Phước Thới", tenTruong: "THCS Phước Thới", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Phước Thới", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Tiểu học Phước Thới", tenTruong: "Tiểu học Phước Thới", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Sóc Trăng", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường TH Sóc Trăng", tenTruong: "Trường TH Sóc Trăng", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Sóc Trăng", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Sóc Trăng", tenTruong: "Trường THCS Sóc Trăng", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Tân An", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Lương Thế Vinh", tenTruong: "Trường THCS Lương Thế Vinh", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Tân An", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường TH Kim Đồng", tenTruong: "Trường TH Kim Đồng", capHoc: "TIEU_HOC", highlighted: true },
  { tenDonVi: "Phường Tân Lộc", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường TH Tân Lộc", tenTruong: "Trường TH Tân Lộc", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Tân Lộc", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS & THPT Tân Lộc", tenTruong: "Trường THCS & THPT Tân Lộc", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Phường Thới An Đông", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Thới An Đông", tenTruong: "Trường THCS Thới An Đông", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Thới An Đông", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường Tiểu Học Thới An Đông", tenTruong: "Trường Tiểu Học Thới An Đông", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Thới Long", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Thới Long", tenTruong: "Trường THCS Thới Long", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Thới Long", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường Tiểu học Thới Long", tenTruong: "Trường Tiểu học Thới Long", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Thốt Nốt", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Thốt Nốt", tenTruong: "Trường THCS Thốt Nốt", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Thốt Nốt", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS và THPT Thới Thuận", tenTruong: "Trường THCS và THPT Thới Thuận", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Phường Thốt Nốt", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường Tiểu học Thốt Nốt", tenTruong: "Trường Tiểu học Thốt Nốt", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Thuận Hưng", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường TH Thuận Hưng", tenTruong: "Trường TH Thuận Hưng", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Thuận Hưng", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Thuận Hưng", tenTruong: "Trường THCS Thuận Hưng", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Thuận Hưng", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS và THPT Thuận Hưng", tenTruong: "Trường THCS và THPT Thuận Hưng", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Phường Trung Nhứt", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường TH Trung Nhứt", tenTruong: "Trường TH Trung Nhứt", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Trung Nhứt", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Trung Nhứt", tenTruong: "Trường THCS Trung Nhứt", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Vị Tân", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường TH Him Lam", tenTruong: "Trường TH Him Lam", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Vị Tân", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Châu Văn Liêm", tenTruong: "Trường THCS Châu Văn Liêm", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Vị Tân", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Châu Văn Liêm - Phân hiệu Hoàng Diệu", tenTruong: "Trường THCS Châu Văn Liêm - Phân hiệu Hoàng Diệu", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Vị Thanh", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường TH Kim Đồng", tenTruong: "Trường TH Kim Đồng", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Phường Vị Thanh", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Lê Quý Đôn", tenTruong: "Trường THCS Lê Quý Đôn", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Vị Thanh", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THPT và THCS Chiêm Thành Tấn", tenTruong: "Trường THPT và THCS Chiêm Thành Tấn", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Phường Vĩnh Châu", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Châu Văn Đơ", tenTruong: "Trường THCS Châu Văn Đơ", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Vĩnh Châu", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS-THPT Vĩnh Châu", tenTruong: "Trường THCS-THPT Vĩnh Châu", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Phường Vĩnh Châu", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường Tiểu học Vĩnh Châu", tenTruong: "Trường Tiểu học Vĩnh Châu", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã An Ninh", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường Phổ thông DTNT THCS An Ninh", tenTruong: "Trường Phổ thông DTNT THCS An Ninh", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã An Ninh", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH An Ninh", tenTruong: "Trường TH An Ninh", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã An Ninh", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS An Hiệp", tenTruong: "Trường THCS An Hiệp", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã An Thạnh", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH An Thạnh", tenTruong: "Trường TH An Thạnh", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã An Thạnh", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS An Thạnh", tenTruong: "Trường THCS An Thạnh", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Châu Thành", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Châu Thành", tenTruong: "Trường TH Châu Thành", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Châu Thành", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH&THCS Châu Thành", tenTruong: "Trường TH&THCS Châu Thành", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Châu Thành", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS & THPT Ngã Sáu", tenTruong: "Trường THCS & THPT Ngã Sáu", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Cờ Đỏ", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Cờ Đỏ", tenTruong: "Trường TH Cờ Đỏ", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Cờ Đỏ", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Cờ Đỏ", tenTruong: "Trường THCS Cờ Đỏ", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Cù Lao Dung", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Cù Lao Dung", tenTruong: "Trường TH Cù Lao Dung", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Cù Lao Dung", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Cù Lao Dung", tenTruong: "Trường THCS Cù Lao Dung", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Đại Hải", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Đại Hải", tenTruong: "Trường TH Đại Hải", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Đại Hải", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Đại Hải", tenTruong: "Trường THCS Đại Hải", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Đại Hải", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS và THPT Phan Văn Hùng", tenTruong: "Trường THCS và THPT Phan Văn Hùng", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Đại Ngãi", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Đại Ngãi", tenTruong: "Trường TH Đại Ngãi", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Đại Ngãi", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Đại Ngãi", tenTruong: "Trường THCS Đại Ngãi", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Đông Hiệp", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH và THCS Đông Hiệp", tenTruong: "Trường TH và THCS Đông Hiệp", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Đông Hiệp", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Đông Hiệp", tenTruong: "Trường TH Đông Hiệp", capHoc: "TIEU_HOC", highlighted: true },
  { tenDonVi: "Xã Đông Phước", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Đông Phước", tenTruong: "Trường TH Đông Phước", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Đông Phước", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Đông Phước", tenTruong: "Trường THCS Đông Phước", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Đông Thuận", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Đông Thuận", tenTruong: "Trường TH Đông Thuận", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Đông Thuận", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Đông Thuận", tenTruong: "Trường THCS Đông Thuận", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Gia Hòa", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Gia Hòa", tenTruong: "Trường TH Gia Hòa", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Gia Hòa", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Gia Hòa", tenTruong: "Trường THCS Gia Hòa", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Hiệp Hưng", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Cây Dương", tenTruong: "Trường TH Cây Dương", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Hiệp Hưng", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH và THCS Hiệp Hưng", tenTruong: "Trường TH và THCS Hiệp Hưng", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Hiệp Hưng", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS và THPT Cây Dương", tenTruong: "Trường THCS và THPT Cây Dương", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Hồ Đắc Kiện", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Hồ Đắc Kiện", tenTruong: "Trường THCS Hồ Đắc Kiện", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Hồ Đắc Kiện", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Hồ Đắc Kiện", tenTruong: "Trường TH Hồ Đắc Kiện", capHoc: "TIEU_HOC", highlighted: true },
  { tenDonVi: "Xã Hòa An", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Hòa An", tenTruong: "Trường TH Hòa An", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Hòa An", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS và THPT Hòa An", tenTruong: "Trường THCS và THPT Hòa An", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Hòa An", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS và THPT Lương Thế Vinh", tenTruong: "Trường THCS và THPT Lương Thế Vinh", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Hòa Tú", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Hòa Tú", tenTruong: "Trường TH Hòa Tú", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Hòa Tú", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS và THPT Hòa Tú", tenTruong: "Trường THCS và THPT Hòa Tú", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Kế Sách", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Kế Sách", tenTruong: "Trường TH Kế Sách", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Kế Sách", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Kế Sách", tenTruong: "Trường THCS Kế Sách", capHoc: "THCS", highlighted: true },
  { tenDonVi: "Xã Lai Hòa", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Lai Hòa", tenTruong: "Trường TH Lai Hòa", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Lai Hòa", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH&THCS Lai Hòa", tenTruong: "Trường TH&THCS Lai Hòa", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Lâm Tân", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Lâm Tân", tenTruong: "Trường THCS Lâm Tân", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Lâm Tân", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Lâm Tân", tenTruong: "Trường TH Lâm Tân", capHoc: "TIEU_HOC", highlighted: true },
  { tenDonVi: "Xã Lịch Hội Thượng", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường PT DTNT THCS Lịch Hội Thượng", tenTruong: "Trường PT DTNT THCS Lịch Hội Thượng", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Lịch Hội Thượng", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Lịch Hội Thượng", tenTruong: "Trường TH Lịch Hội Thượng", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Lịch Hội Thượng", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Lịch Hội Thượng", tenTruong: "Trường THCS Lịch Hội Thượng", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Lịch Hội Thượng", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS và THPT Lịch Hội Thượng", tenTruong: "Trường THCS và THPT Lịch Hội Thượng", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Long Hưng", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Long Hưng", tenTruong: "Trường TH Long Hưng", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Long Hưng", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS và THPT Long Hưng", tenTruong: "Trường THCS và THPT Long Hưng", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Lương Tâm", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Lương Tâm", tenTruong: "Trường TH Lương Tâm", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Lương Tâm", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS và THPT Lương Tâm", tenTruong: "Trường THCS và THPT Lương Tâm", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Mỹ Hương", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Mỹ Hương", tenTruong: "Trường TH Mỹ Hương", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Mỹ Hương", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Mỹ Hương", tenTruong: "Trường THCS Mỹ Hương", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Ngọc Tố", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Ngọc Tố", tenTruong: "Trường TH Ngọc Tố", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Ngọc Tố", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Ngọc Tố", tenTruong: "Trường THCS Ngọc Tố", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Ngọc Tố", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS và THPT Ngọc Tố", tenTruong: "Trường THCS và THPT Ngọc Tố", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Nhơn Ái", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Nhơn Ái", tenTruong: "Trường TH Nhơn Ái", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Nhơn Ái", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Nhơn Ái", tenTruong: "Trường THCS Nhơn Ái", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Nhơn Mỹ", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Nhơn Mỹ", tenTruong: "Trường TH Nhơn Mỹ", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Nhơn Mỹ", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Nhơn Mỹ", tenTruong: "Trường THCS Nhơn Mỹ", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Nhu Gia", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường Phổ thông Dân tộc nội trú THCS & THPT Thạnh Phú", tenTruong: "Trường Phổ thông Dân tộc nội trú THCS & THPT Thạnh Phú", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Nhu Gia", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Nhu Gia", tenTruong: "Trường TH Nhu Gia", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Nhu Gia", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS và THPT Văn Ngọc Chính", tenTruong: "Trường THCS và THPT Văn Ngọc Chính", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Nhu Gia", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường Tiểu học và THCS Nhu Gia", tenTruong: "Trường Tiểu học và THCS Nhu Gia", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Phong Điền", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Phong Điền", tenTruong: "Trường TH Phong Điền", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Phong Điền", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Phong Điền", tenTruong: "Trường THCS Phong Điền", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Phú Hữu", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Ngô Hữu Hạnh", tenTruong: "Trường TH Ngô Hữu Hạnh", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Phú Hữu", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Lê Hồng Phong", tenTruong: "Trường THCS Lê Hồng Phong", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Phú Hữu", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS và THPT Phú Hữu (Phân hiệu Nam Kỳ Khởi Nghĩa)", tenTruong: "Trường THCS và THPT Phú Hữu (Phân hiệu Nam Kỳ Khởi Nghĩa)", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Phú Lộc", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường PTDTNT THCS Phú Lộc", tenTruong: "Trường PTDTNT THCS Phú Lộc", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Phú Lộc", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Phú Lộc", tenTruong: "Trường TH Phú Lộc", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Phú Lộc", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Phú Lộc", tenTruong: "Trường THCS Phú Lộc", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Phú Lộc", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS và THPT Hưng Lợi", tenTruong: "Trường THCS và THPT Hưng Lợi", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Phú Tâm", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Phú Tâm", tenTruong: "Trường TH Phú Tâm", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Phú Tâm", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Phú Tâm", tenTruong: "Trường THCS Phú Tâm", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Phụng Hiệp", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Đoàn Văn Chia", tenTruong: "Trường TH Đoàn Văn Chia", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Phụng Hiệp", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Hòa Mỹ", tenTruong: "Trường THCS Hòa Mỹ", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Phương Bình", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Phương Bình", tenTruong: "Trường TH Phương Bình", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Phương Bình", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Tây Đô", tenTruong: "Trường THCS Tây Đô", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Tài Văn", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Tài Văn", tenTruong: "Trường TH Tài Văn", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Tài Văn", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Tài Văn", tenTruong: "Trường THCS Tài Văn", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Tân Bình", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Tân Bình", tenTruong: "Trường TH Tân Bình", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Tân Bình", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Tân Bình", tenTruong: "Trường THCS Tân Bình", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Tân Hòa", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Tân Hòa", tenTruong: "Trường TH Tân Hòa", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Tân Hòa", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Tân Hòa", tenTruong: "Trường THCS Tân Hòa", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Tân Long", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Tân Long", tenTruong: "Trường TH Tân Long", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Tân Long", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH&THCS Tân Long", tenTruong: "Trường TH&THCS Tân Long", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Tân Long", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS & THPT Thạnh Tân", tenTruong: "Trường THCS & THPT Thạnh Tân", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Tân Thạnh", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Tân Thạnh", tenTruong: "Trường TH Tân Thạnh", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Tân Thạnh", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Tân Thạnh", tenTruong: "Trường THCS Tân Thạnh", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Thạnh An", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Thạnh An", tenTruong: "Trường TH Thạnh An", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Thạnh An", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Thạnh An", tenTruong: "Trường THCS Thạnh An", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Thạnh Hòa", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Thạnh Hòa", tenTruong: "Trường TH Thạnh Hòa", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Thạnh Hòa", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Thạnh Hòa", tenTruong: "Trường THCS Thạnh Hòa", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Thạnh Hòa", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS và THPT Thạnh Hòa", tenTruong: "Trường THCS và THPT Thạnh Hòa", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Thạnh Phú", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Thạnh Phú", tenTruong: "Trường TH Thạnh Phú", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Thạnh Phú", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Thạnh Phú", tenTruong: "Trường THCS Thạnh Phú", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Thạnh Quới", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường Tiểu học Thạnh Quới", tenTruong: "Trường Tiểu học Thạnh Quới", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Thạnh Quới", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Thạnh Quới", tenTruong: "Trường THCS Thạnh Quới", capHoc: "THCS", highlighted: true },
  { tenDonVi: "Xã Thạnh Xuân", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường PTDT NT THCS Him Lam", tenTruong: "Trường PTDT NT THCS Him Lam", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Thạnh Xuân", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Thạnh Xuân", tenTruong: "Trường TH Thạnh Xuân", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Thới An Hội", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường PTDTNT THCS HUYỆN KẾ SÁCH", tenTruong: "Trường PTDTNT THCS HUYỆN KẾ SÁCH", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Thới An Hội", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Thới An Hội", tenTruong: "Trường TH Thới An Hội", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Thới An Hội", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Thới An Hội", tenTruong: "Trường THCS Thới An Hội", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Thới Hưng", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Thới Hưng", tenTruong: "Trường TH Thới Hưng", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Thới Hưng", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS và THPT Trần Ngọc Hoằng", tenTruong: "Trường THCS và THPT Trần Ngọc Hoằng", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Thới Lai", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Thới Lai", tenTruong: "Trường THCS Thới Lai", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Thới Lai", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường Tiểu học Thới Lai", tenTruong: "Trường Tiểu học Thới Lai", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Thuận Hòa", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Thuận Hòa", tenTruong: "Trường TH Thuận Hòa", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Thuận Hòa", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Thuận Hòa", tenTruong: "Trường THCS Thuận Hòa", capHoc: "THCS", highlighted: true },
  { tenDonVi: "Xã Trần Đề", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Trần Đề", tenTruong: "Trường THCS Trần Đề", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Trần Đề", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS và THPT Trần Đề", tenTruong: "Trường THCS và THPT Trần Đề", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Trần Đề", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Trần Đề", tenTruong: "Trường TH Trần Đề", capHoc: "TIEU_HOC", highlighted: true },
  { tenDonVi: "Xã Trung Hưng", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Trung Hưng", tenTruong: "Trường TH Trung Hưng", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Trung Hưng", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Trung Hưng", tenTruong: "Trường THCS Trung Hưng", capHoc: "THCS", highlighted: true },
  { tenDonVi: "Xã Trường Khánh", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Trường Khánh", tenTruong: "Trường TH Trường Khánh", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Trường Khánh", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS&THPT Dương Kỳ Hiệp", tenTruong: "Trường THCS&THPT Dương Kỳ Hiệp", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Trường Long Tây", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Trường Long Tây", tenTruong: "Trường TH Trường Long Tây", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Trường Long Tây", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS & THPT Trường Long Tây", tenTruong: "Trường THCS & THPT Trường Long Tây", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Trường Long Tây", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Trường Long A", tenTruong: "Trường THCS Trường Long A", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Trường Thành", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Trường Thành", tenTruong: "Trường TH Trường Thành", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Trường Thành", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Trường Thành", tenTruong: "Trường THCS Trường Thành", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Trường Xuân", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Trường Xuân", tenTruong: "Trường TH Trường Xuân", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Trường Xuân", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Trường Xuân", tenTruong: "Trường THCS Trường Xuân", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Trường Xuân", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS và THPT Trường Xuân", tenTruong: "Trường THCS và THPT Trường Xuân", capHoc: "LIEN_CAP", highlighted: true },
  { tenDonVi: "Xã Vị Thanh 1", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Vũ Đình Liệu", tenTruong: "Trường TH Vũ Đình Liệu", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Vị Thanh 1", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Vị Bình & THPT Lê Hồng Phong", tenTruong: "Trường THCS Vị Bình & THPT Lê Hồng Phong", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Vị Thanh 1", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Vị Thanh", tenTruong: "Trường THCS Vị Thanh", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Vị Thủy", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Võ Nguyên Giáp", tenTruong: "Trường TH Võ Nguyên Giáp", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Vị Thủy", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Ngô Quốc Trị", tenTruong: "Trường THCS Ngô Quốc Trị", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Vĩnh Hải", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Vĩnh Hải", tenTruong: "Trường TH Vĩnh Hải", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Vĩnh Hải", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Vĩnh Hải", tenTruong: "Trường THCS Vĩnh Hải", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Vĩnh Lợi", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Vĩnh Lợi", tenTruong: "Trường TH Vĩnh Lợi", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Vĩnh Lợi", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Vĩnh Lợi", tenTruong: "Trường THCS Vĩnh Lợi", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Vĩnh Thạnh", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Vĩnh Thạnh", tenTruong: "Trường TH Vĩnh Thạnh", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Vĩnh Thạnh", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Vĩnh Thạnh", tenTruong: "Trường THCS Vĩnh Thạnh", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Vĩnh Thuận Đông", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Vĩnh Thuận Đông", tenTruong: "Trường TH Vĩnh Thuận Đông", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Vĩnh Thuận Đông", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Vĩnh Thuận Đông", tenTruong: "Trường THCS Vĩnh Thuận Đông", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Vĩnh Trinh", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Vĩnh Trinh", tenTruong: "Trường TH Vĩnh Trinh", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Vĩnh Trinh", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Vĩnh Trinh", tenTruong: "Trường THCS Vĩnh Trinh", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Vĩnh Tường", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH - THCS Trần Đại Nghĩa", tenTruong: "Trường TH - THCS Trần Đại Nghĩa", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Vĩnh Tường", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Mạc Đĩnh Chi", tenTruong: "Trường TH Mạc Đĩnh Chi", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Vĩnh Tường", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS - THPT Vĩnh Tường", tenTruong: "Trường THCS - THPT Vĩnh Tường", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Vĩnh Viễn", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Phạm Thị Gạo", tenTruong: "Trường TH Phạm Thị Gạo", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Vĩnh Viễn", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Trương Tấn Lập", tenTruong: "Trường THCS Trương Tấn Lập", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Xà Phiên", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Xà Phiên", tenTruong: "Trường TH Xà Phiên", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Xà Phiên", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Xà Phiên", tenTruong: "Trường THCS Xà Phiên", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Phường Vĩnh Phước", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường tiểu học Vĩnh Phước", tenTruong: "Trường tiểu học Vĩnh Phước", capHoc: "TIEU_HOC", highlighted: true },
  { tenDonVi: "Phường Vĩnh Phước", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường PT DTNT THCS và THPT Vĩnh Châu", tenTruong: "Trường PT DTNT THCS và THPT Vĩnh Châu", capHoc: "LIEN_CAP", highlighted: true },
  { tenDonVi: "Phường Vĩnh Phước", loaiDonVi: "PHUONG", tenLienDoi: "Liên đội Trường THCS Vĩnh Phước", tenTruong: "Trường THCS Vĩnh Phước", capHoc: "THCS", highlighted: true },
  { tenDonVi: "Xã Trường Long", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Trường Long", tenTruong: "Trường TH Trường Long", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Trường Long", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Trường Long", tenTruong: "Trường THCS Trường Long", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Hỏa Lựu", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Nguyễn Trung Trực", tenTruong: "Trường TH Nguyễn Trung Trực", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Hỏa Lựu", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Nguyễn Việt Hồng", tenTruong: "Trường THCS Nguyễn Việt Hồng", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Tân Phước Hưng", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Tân Phước Hưng", tenTruong: "Trường TH Tân Phước Hưng", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Tân Phước Hưng", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Tân Phước Hưng", tenTruong: "Trường THCS Tân Phước Hưng", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã An Lạc Thôn", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH An Lạc Thôn", tenTruong: "Trường TH An Lạc Thôn", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã An Lạc Thôn", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS An Lạc Thôn", tenTruong: "Trường THCS An Lạc Thôn", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Phong Nẫm", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH và THCS Phong Nẫm", tenTruong: "Trường TH và THCS Phong Nẫm", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Mỹ Tú", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Mỹ Tú", tenTruong: "Trường TH Mỹ Tú", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Mỹ Tú", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Dân tộc nội trú Mỹ Tú", tenTruong: "Trường THCS Dân tộc nội trú Mỹ Tú", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Mỹ Tú", loaiDonVi: "XA", tenLienDoi: "Liên đội THCS & THPT Mỹ Thuận", tenTruong: "THCS & THPT Mỹ Thuận", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Mỹ Tú", loaiDonVi: "XA", tenLienDoi: "Liên đội THCS & THPT Huỳnh Hữu Nghĩa", tenTruong: "THCS & THPT Huỳnh Hữu Nghĩa", capHoc: "LIEN_CAP", highlighted: false },
  { tenDonVi: "Xã Mỹ Phước", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Mỹ Phước A", tenTruong: "Trường TH Mỹ Phước A", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Mỹ Phước", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Mỹ Phước A", tenTruong: "Trường THCS Mỹ Phước A", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Long Phú", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Long Phú", tenTruong: "Trường TH Long Phú", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Long Phú", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Long Phú", tenTruong: "Trường THCS Long Phú", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Liêu Tú", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Liêu Tú", tenTruong: "Trường THCS Liêu Tú", capHoc: "THCS", highlighted: false },
  { tenDonVi: "Xã Liêu Tú", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Liêu Tú", tenTruong: "Trường TH Liêu Tú", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Thạnh Thới An", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường TH Thạnh Thới An", tenTruong: "Trường TH Thạnh Thới An", capHoc: "TIEU_HOC", highlighted: false },
  { tenDonVi: "Xã Thạnh Thới An", loaiDonVi: "XA", tenLienDoi: "Liên đội Trường THCS Thạnh Thới An", tenTruong: "Trường THCS Thạnh Thới An", capHoc: "THCS", highlighted: false },
];

function pad3(n: number): string {
  return String(n).padStart(3, '0');
}

export function buildOfficialDonViAndLienDoi(createdAt = '2026-09-01T08:00:00.000Z'): {
  donVis: DonVi[];
  lienDois: LienDoi[];
} {
  const wardMap = new Map<string, DonVi>();
  const wardOrder: DonVi[] = [];
  const wardSchoolCount = new Map<string, number>();

  OFFICIAL_DIRECTORY_ENTRIES.forEach((entry) => {
    if (!wardMap.has(entry.tenDonVi)) {
      const idx = wardOrder.length + 1;
      const code = `${entry.loaiDonVi === 'XA' ? 'XA' : 'PH'}-${pad3(idx)}`;
      const dv: DonVi = {
        donViId: `DV-CT-${pad3(idx)}`,
        maDonVi: code,
        tenDonVi: entry.tenDonVi,
        loaiDonVi: entry.loaiDonVi,
        parentId: 'DV-TPCT',
        soLienDoiKeHoach: 0,
        ngayHieuLuc: '2026-09-01',
        recordStatus: 'ACTIVE',
        ghiChu: 'Danh mục chính thức từ THONG KE LIEN DOI.pdf',
      };
      wardMap.set(entry.tenDonVi, dv);
      wardOrder.push(dv);
    }
    const dv = wardMap.get(entry.tenDonVi)!;
    wardSchoolCount.set(dv.donViId, (wardSchoolCount.get(dv.donViId) || 0) + 1);
  });

  wardOrder.forEach((dv) => {
    dv.soLienDoiKeHoach = wardSchoolCount.get(dv.donViId) || 0;
  });

  const lienDois: LienDoi[] = OFFICIAL_DIRECTORY_ENTRIES.map((entry, i) => {
    const dv = wardMap.get(entry.tenDonVi)!;
    const seq = pad3(i + 1);
    return {
      lienDoiId: `LD-CT-${seq}`,
      maLienDoi: `LD-${seq}`,
      donViId: dv.donViId,
      tenLienDoi: entry.tenLienDoi,
      tenTruong: entry.tenTruong,
      capHoc: entry.capHoc,
      hieuTruong: '',
      giaoVienTPT: '',
      emailTPT: '',
      tongSoHocSinh: 0,
      tongSoThieuNhi: 0,
      tongSoDoiVien: 0,
      tongSoSaoNhiDong: 0,
      soChiDoi: 0,
      soLopNhiDong: 0,
      coChiBoDang: false,
      datChuanLienDoi: false,
      sapNhapTuLienDoiId: '',
      recordStatus: 'ACTIVE',
      createdAt,
      updatedAt: createdAt,
    };
  });

  const cityUnit: DonVi = {
    donViId: 'DV-TPCT',
    maDonVi: 'CT-000',
    tenDonVi: 'Hội đồng Đội Thành phố Cần Thơ',
    loaiDonVi: 'THANH_PHO',
    nguoiPhuTrach: 'Hội đồng Đội TP Cần Thơ',
    emailLienHe: 'hoidongdoi.tp@cantho.demo.vn',
    soLienDoiKeHoach: lienDois.length,
    ngayHieuLuc: '2026-09-01',
    recordStatus: 'ACTIVE',
    ghiChu: `Đơn vị cấp thành phố (${wardOrder.length} xã/phường, ${lienDois.length} Liên đội chính thức)`,
  };

  return { donVis: [cityUnit, ...wardOrder], lienDois };
}

/**
 * Tạo trạng thái khởi đầu với danh mục CHÍNH THỨC 103 xã/phường & 239 Liên đội.
 * Không gán số liệu giả lập (số học sinh, điểm số, báo cáo) lên các trường thật.
 */
export function createOfficialDirectoryDatabaseState(): DatabaseState {
  const base = createInitialSeedData();
  const { donVis, lienDois } = buildOfficialDonViAndLienDoi();

  const nkWard = donVis.find((d) => d.tenDonVi === 'Phường Ninh Kiều') || donVis[1];
  const taWard = donVis.find((d) => d.tenDonVi === 'Phường Tân An') || donVis[2];

  const hasOwner = base.USERS.some((u) => u.email.trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL);
  const ownerUser = {
    userId: 'USR-OWNER',
    email: OWNER_SUPER_ADMIN_EMAIL,
    fullName: 'Chủ sở hữu hệ thống (Phú Tân An)',
    position: 'Quản trị viên cấp cao (Chủ sở hữu)',
    roles: ['SUPER_ADMIN' as const],
    donViIds: ['DV-TPCT'],
    lienDoiIds: [],
    active: true,
    lastLoginAt: new Date().toISOString(),
    createdAt: '2026-09-01T08:00:00.000Z',
    updatedAt: new Date().toISOString(),
  };

  const baseStaff = [
    ...(hasOwner ? [] : [ownerUser]),
    ...base.USERS
      .filter((u) => u.userId !== 'USR-SCH-01')
      .map((u) => {
        if (u.userId === 'USR-DIST-NK') {
          return {
            ...u,
            position: 'Phụ trách Hội đồng Đội Phường Ninh Kiều',
            donViIds: [nkWard.donViId, taWard.donViId].filter(Boolean),
            lienDoiIds: [],
          };
        }
        return u;
      }),
  ];

  // Tự động cấp tài khoản quản trị cấp TP, 103 tài khoản Xã/Phường (CT-<loại><tên>) và 239 tài khoản Liên đội
  const { users: withAdmins } = ensureCityAdminAccounts(baseStaff);
  const { users: withWards } = ensureWardAccounts(withAdmins, donVis);
  const { users } = ensureSchoolAccounts(withWards, donVis, lienDois);

  return {
    ...base,
    activeUserId: 'USR-OWNER',
    isDemoData: false,
    USERS: users,
    DON_VI: donVis,
    LIEN_DOI: lienDois,
    TO_CHUC_DOI: [],
    HOAT_DONG: [],
    THAM_GIA: [],
    THAM_GIA_SAN_CHOI: [],
    REN_LUYEN: [],
    HO_TRO: [],
    QUYEN_TRE_EM: [],
    BAO_VE_TRE_EM: [],
    KIEM_TRA: [],
    DOI_MOI: [],
    CHAM_DIEM: [],
    BAO_CAO: [],
    VAN_BAN: [],
    AUDIT_LOG: [
      {
        logId: 'LOG-OFFICIAL-DIR',
        timestamp: new Date().toISOString(),
        userId: 'SYSTEM',
        userEmail: 'system@cantho.gov.vn',
        userRole: 'SUPER_ADMIN',
        action: 'CREATE',
        tableName: 'LIEN_DOI',
        recordId: 'PDF-103-239',
        summary: `Nạp danh mục chính thức từ THONG KE LIEN DOI.pdf: ${donVis.length - 1} xã/phường (31 phường, 72 xã) và ${lienDois.length} Liên đội.`,
      },
    ],
  };
}

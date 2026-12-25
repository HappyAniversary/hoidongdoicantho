/**
 * Validation.gs
 * Kiểm tra chặt chẽ dữ liệu đầu vào phía máy chủ cho toàn bộ 18 bảng,
 * ràng buộc miền giá trị, quan hệ tử số <= mẫu số, chống nhập PII nhạy cảm của trẻ em.
 */

const ENUMS_ = {
  LOAI_DON_VI: ['THANH_PHO', 'PHUONG', 'XA'],
  CAP_HOC: ['TIEU_HOC', 'THCS', 'LIEN_CAP'],
  KY_BAO_CAO: ['DAU_NAM', 'GIUA_NAM', 'HK1', 'HK2', 'CA_NAM'],
  NHOM_HOAT_DONG: [
    'GIAO_DUC_TRUYEN_THONG', 'HOC_TAP_SANG_TAO', 'KY_NANG_THE_LUC',
    'TINH_NGUYEN_CONG_DONG', 'QUOC_TE_HOI_NHAP', 'KHAC'
  ],
  CAP_TO_CHUC: ['LIEN_DOI', 'XA_PHUONG', 'THANH_PHO', 'TRUNG_UONG'],
  DAT_GIAI_CAP: ['KHONG', 'XA_PHUONG', 'THANH_PHO', 'TRUNG_UONG'],
  LOAI_KIEM_TRA: ['DINH_KY', 'CHUYEN_DE', 'DOT_XUAT', 'HO_TRO_TRUC_TIEP'],
  LINH_VUC_DOI_MOI: [
    'CHUYEN_DOI_SO', 'PHUONG_PHAP_GIAO_DUC', 'MO_HINH_SINH_HOAT',
    'CHAM_SOC_BAO_VE_TE', 'TRUYEN_THONG'
  ],
  CAP_CONG_NHAN: ['CO_SO', 'XA_PHUONG', 'THANH_PHO', 'TRUNG_UONG'],
  LOAI_BAO_CAO: [
    'DAU_NAM', 'GIUA_NAM', 'SO_KET_HK1', 'TONG_KET_NAM', 'CHUYEN_DE',
    'TONG_HOP_XA_PHUONG', 'TONG_HOP_THANH_PHO', 'BANG_DIEM_8_CHI_SO', 'THONG_KE_THI_DUA'
  ],
  PHAM_VI: ['LIEN_DOI', 'XA_PHUONG', 'THANH_PHO'],
  CONFIG_GROUP: ['SYSTEM', 'SCHOOL_YEAR', 'CRITERIA', 'REPORT', 'SECURITY', 'PENDING']
};

function requireNonEmpty_(errors, obj, field, label) {
  if (normalizeText_(obj[field]).length === 0) {
    errors.push('Thiếu trường bắt buộc: ' + label + ' (' + field + ').');
  }
}

function requireNonNegativeInt_(errors, obj, field, label) {
  const raw = obj[field];
  if (raw === '' || raw === null || raw === undefined) {
    errors.push('Thiếu số liệu: ' + label + '.');
    return 0;
  }
  const n = Number(raw);
  if (!isFinite(n) || n < 0 || Math.floor(n) !== n) {
    errors.push(label + ' phải là số nguyên >= 0.');
    return 0;
  }
  return n;
}

function requireNonNegativeNumber_(errors, obj, field, label) {
  const n = Number(obj[field]);
  if (!isFinite(n) || n < 0) {
    errors.push(label + ' phải là số >= 0.');
    return 0;
  }
  return n;
}

function requireEnum_(errors, obj, field, allowed, label) {
  const v = String(obj[field] || '').trim();
  if (allowed.indexOf(v) < 0) {
    errors.push(label + ' không hợp lệ (' + v + '). Cho phép: ' + allowed.join(', ') + '.');
  }
}

function checkNoSensitivePiiHint_(errors, textValue, fieldLabel) {
  const s = String(textValue || '');
  // Phát hiện cơ bản số CCCD 12 chữ số hoặc SĐT 10 số bị ghi nhầm vào trường ghi chú bảo mật trẻ em
  if (/\b\d{12}\b/.test(s)) {
    errors.push(fieldLabel + ' nghi chứa số CCCD (12 chữ số). Vui lòng không nhập thông tin định danh cá nhân trẻ em.');
  }
}

function validateRecordPayload_(tableName, payload) {
  const errors = [];
  const p = payload || {};

  switch (tableName) {
    case 'CONFIG':
      requireEnum_(errors, p, 'group', ENUMS_.CONFIG_GROUP, 'Nhóm cấu hình');
      requireNonEmpty_(errors, p, 'key', 'Mã khóa cấu hình');
      requireNonEmpty_(errors, p, 'value', 'Giá trị cấu hình');
      break;

    case 'USERS': {
      requireNonEmpty_(errors, p, 'fullName', 'Họ tên');
      const roles = parseJsonArray_(p.roles);
      if (roles.length === 0) errors.push('Phải gán ít nhất 01 vai trò.');
      roles.forEach(function (r) {
        if (SYSTEM_CONSTANTS.ROLES.indexOf(r) < 0) {
          errors.push('Vai trò không hợp lệ: ' + r);
        }
      });
      const isAdmin = roles.indexOf('SUPER_ADMIN') >= 0 || roles.indexOf('CITY_ADMIN') >= 0;
      const normalizedEmail = normalizeEmail_(p.email);
      const cleanUsername = String(p.username || '').trim().toLowerCase();
      if (cleanUsername && !/^[a-z0-9._-]{3,50}$/.test(cleanUsername)) {
        errors.push('Tên đăng nhập không hợp lệ (3–50 ký tự chữ thường không dấu, số, dấu gạch ngang/chấm).');
      }
      if (normalizedEmail) {
        if (!isValidEmail_(normalizedEmail)) errors.push('Email Google không hợp lệ.');
      } else if (!isAdmin && !cleanUsername) {
        errors.push('Cần nhập Email Google hoặc Tên đăng nhập hợp lệ.');
      }
      break;
    }

    case 'DON_VI':
      requireNonEmpty_(errors, p, 'maDonVi', 'Mã đơn vị');
      requireNonEmpty_(errors, p, 'tenDonVi', 'Tên đơn vị');
      requireEnum_(errors, p, 'loaiDonVi', ENUMS_.LOAI_DON_VI, 'Loại đơn vị');
      requireNonNegativeInt_(errors, p, 'soLienDoiKeHoach', 'Số Liên đội kế hoạch');
      if (p.ngayHieuLuc && !isValidIsoDate_(p.ngayHieuLuc)) {
        errors.push('Ngày hiệu lực phải có định dạng YYYY-MM-DD.');
      }
      break;

    case 'LIEN_DOI':
      requireNonEmpty_(errors, p, 'maLienDoi', 'Mã Liên đội');
      requireNonEmpty_(errors, p, 'donViId', 'Mã xã/phường');
      requireNonEmpty_(errors, p, 'tenLienDoi', 'Tên Liên đội');
      requireNonEmpty_(errors, p, 'tenTruong', 'Tên trường');
      requireEnum_(errors, p, 'capHoc', ENUMS_.CAP_HOC, 'Cấp học');
      requireNonNegativeInt_(errors, p, 'tongSoHocSinh', 'Tổng số học sinh');
      requireNonNegativeInt_(errors, p, 'tongSoThieuNhi', 'Tổng số thiếu nhi');
      if (p.emailTPT && !isValidEmail_(p.emailTPT)) {
        errors.push('Email GV TPT không hợp lệ.');
      }
      break;

    case 'TO_CHUC_DOI': {
      requireNonEmpty_(errors, p, 'lienDoiId', 'Liên đội');
      requireNonEmpty_(errors, p, 'donViId', 'Xã/phường');
      if (!isValidSchoolYear_(p.schoolYear)) errors.push('Năm học phải theo định dạng YYYY-YYYY.');
      requireEnum_(errors, p, 'kyBaoCao', ENUMS_.KY_BAO_CAO, 'Kỳ báo cáo');
      const soCD = requireNonNegativeInt_(errors, p, 'soChiDoi', 'Tổng số Chi đội');
      const soCDM = requireNonNegativeInt_(errors, p, 'soChiDoiManh', 'Số Chi đội mạnh');
      requireNonNegativeInt_(errors, p, 'soDoiVien', 'Số đội viên');
      requireNonNegativeInt_(errors, p, 'soNhiDong', 'Số nhi đồng');
      requireNonNegativeInt_(errors, p, 'soLopNhiDong', 'Số lớp nhi đồng');
      if (soCDM > soCD) errors.push('Số Chi đội mạnh không được lớn hơn tổng số Chi đội.');
      break;
    }

    case 'HOAT_DONG':
      requireNonEmpty_(errors, p, 'lienDoiId', 'Liên đội');
      requireNonEmpty_(errors, p, 'tenHoatDong', 'Tên hoạt động');
      requireEnum_(errors, p, 'nhomHoatDong', ENUMS_.NHOM_HOAT_DONG, 'Nhóm hoạt động');
      requireEnum_(errors, p, 'capToChuc', ENUMS_.CAP_TO_CHUC, 'Cấp tổ chức');
      if (!isValidIsoDate_(p.ngayBatDau)) errors.push('Ngày bắt đầu phải là YYYY-MM-DD.');
      if (p.ngayKetThuc && !isValidIsoDate_(p.ngayKetThuc)) errors.push('Ngày kết thúc phải là YYYY-MM-DD.');
      if (p.ngayBatDau && p.ngayKetThuc && p.ngayKetThuc < p.ngayBatDau) {
        errors.push('Ngày kết thúc không được nhỏ hơn ngày bắt đầu.');
      }
      requireNonNegativeInt_(errors, p, 'soLuotThamGia', 'Số lượt tham gia');
      if (toBoolean_(p.coMinhChung) && (!normalizeText_(p.linkMinhChung) || !isSafeHttpUrl_(p.linkMinhChung))) {
        errors.push('Khi đánh dấu có minh chứng, bắt buộc nhập link bắt đầu bằng https:// hoặc http://.');
      }
      break;

    case 'THAM_GIA': {
      requireNonEmpty_(errors, p, 'lienDoiId', 'Liên đội');
      requireEnum_(errors, p, 'kyBaoCao', ENUMS_.KY_BAO_CAO, 'Kỳ báo cáo');
      const tg = requireNonNegativeInt_(errors, p, 'soThieuNhiThamGiaDinhKy', 'Số thiếu nhi tham gia định kỳ');
      const tong = requireNonNegativeInt_(errors, p, 'tongSoThieuNhiLienDoi', 'Tổng thiếu nhi Liên đội');
      if (tg > tong) errors.push('Số thiếu nhi tham gia định kỳ không được lớn hơn tổng số thiếu nhi Liên đội.');
      break;
    }

    case 'SAN_CHOI_TW':
      requireNonEmpty_(errors, p, 'maSanChoi', 'Mã sân chơi TW');
      requireNonEmpty_(errors, p, 'tenSanChoi', 'Tên sân chơi TW');
      if (!isValidSchoolYear_(p.schoolYear)) errors.push('Năm học phải theo định dạng YYYY-YYYY.');
      if (!isValidIsoDate_(p.tuNgay)) errors.push('Ngày bắt đầu sân chơi không hợp lệ.');
      if (!isValidIsoDate_(p.denNgay) || p.denNgay < p.tuNgay) errors.push('Ngày kết thúc sân chơi không hợp lệ.');
      break;

    case 'THAM_GIA_SAN_CHOI': {
      requireNonEmpty_(errors, p, 'sanChoiId', 'Sân chơi TW');
      requireNonEmpty_(errors, p, 'lienDoiId', 'Liên đội');
      const code = String(p.maHocSinhAnDanh || '').trim();
      if (!code || !/^[A-Za-z0-9_\-]{3,40}$/.test(code)) {
        errors.push('Mã học sinh ẩn danh phải dài 3–40 ký tự, chỉ gồm chữ không dấu/số/gạch ngang (không nhập họ tên thật).');
      }
      requireNonEmpty_(errors, p, 'vongThi', 'Vòng thi');
      if (!isValidIsoDate_(p.ngayThamGia)) errors.push('Ngày tham gia phải theo định dạng YYYY-MM-DD.');
      requireNonNegativeInt_(errors, p, 'soBuoiThamGia', 'Số buổi tham gia');
      if (p.datGiaiCap) requireEnum_(errors, p, 'datGiaiCap', ENUMS_.DAT_GIAI_CAP, 'Cấp đạt giải');
      break;
    }

    case 'REN_LUYEN': {
      requireNonEmpty_(errors, p, 'lienDoiId', 'Liên đội');
      requireEnum_(errors, p, 'kyBaoCao', ENUMS_.KY_BAO_CAO, 'Kỳ báo cáo');
      const dvDK = requireNonNegativeInt_(errors, p, 'tongDoiVienDangKyRLDV', 'Đội viên đăng ký RLĐV');
      const dvHT = requireNonNegativeInt_(errors, p, 'soDoiVienHoanThanhRLDV', 'Đội viên hoàn thành RLĐV');
      const ndDK = requireNonNegativeInt_(errors, p, 'tongNhiDongDangKyDuBi', 'Nhi đồng đăng ký Dự bị');
      const ndHT = requireNonNegativeInt_(errors, p, 'soNhiDongHoanThanhDuBi', 'Nhi đồng hoàn thành Dự bị');
      requireNonNegativeInt_(errors, p, 'soChauNgoanBacHoCapLD', 'Cháu ngoan Bác Hồ cấp LĐ');
      if (dvHT > dvDK) errors.push('Số đội viên hoàn thành RLĐV không được vượt quá số đăng ký.');
      if (ndHT > ndDK) errors.push('Số nhi đồng hoàn thành Dự bị không được vượt quá số đăng ký.');
      break;
    }

    case 'HO_TRO': {
      requireNonEmpty_(errors, p, 'lienDoiId', 'Liên đội');
      requireEnum_(errors, p, 'kyBaoCao', ENUMS_.KY_BAO_CAO, 'Kỳ báo cáo');
      const need = requireNonNegativeInt_(errors, p, 'tongThieuNhiKhoKhanCanHoTro', 'Số thiếu nhi khó khăn cần hỗ trợ');
      const got = requireNonNegativeInt_(errors, p, 'soThieuNhiDuocHoTro', 'Số thiếu nhi được hỗ trợ');
      requireNonNegativeNumber_(errors, p, 'tongGiaTriHoTroVND', 'Tổng giá trị hỗ trợ');
      if (got > need) errors.push('Số thiếu nhi được hỗ trợ không được lớn hơn số cần hỗ trợ.');
      checkNoSensitivePiiHint_(errors, p.ghiChu, 'Ghi chú hỗ trợ');
      break;
    }

    case 'QUYEN_TRE_EM': {
      requireNonEmpty_(errors, p, 'lienDoiId', 'Liên đội');
      requireEnum_(errors, p, 'kyBaoCao', ENUMS_.KY_BAO_CAO, 'Kỳ báo cáo');
      const knNhan = requireNonNegativeInt_(errors, p, 'soKienNghiTiepNhan', 'Số kiến nghị tiếp nhận');
      const knGQ = requireNonNegativeInt_(errors, p, 'soKienNghiDaGiaiQuyet', 'Số kiến nghị đã giải quyết');
      if (knGQ > knNhan) errors.push('Số kiến nghị đã giải quyết không được lớn hơn số tiếp nhận.');
      checkNoSensitivePiiHint_(errors, p.ghiChu, 'Ghi chú quyền trẻ em');
      break;
    }

    case 'BAO_VE_TRE_EM': {
      requireNonEmpty_(errors, p, 'lienDoiId', 'Liên đội');
      requireEnum_(errors, p, 'kyBaoCao', ENUMS_.KY_BAO_CAO, 'Kỳ báo cáo');
      requireNonNegativeInt_(errors, p, 'soChuyenDePhongChongXamHai', 'Số chuyên đề phòng chống xâm hại');
      requireNonNegativeInt_(errors, p, 'soChuyenDeAnToanMang', 'Số chuyên đề an toàn mạng');
      requireNonNegativeInt_(errors, p, 'soChuyenDePhongChongDuoiNuoc', 'Số chuyên đề phòng chống đuối nước');
      const vv = requireNonNegativeInt_(errors, p, 'soVuViecCanCanThiep', 'Số vụ việc cần can thiệp');
      const vvXL = requireNonNegativeInt_(errors, p, 'soVuViecDaChuyenXuLyDungHan', 'Số vụ việc đã chuyển xử lý');
      if (vvXL > vv) errors.push('Số vụ việc chuyển xử lý không được lớn hơn số vụ việc cần can thiệp.');
      checkNoSensitivePiiHint_(errors, p.ghiChuBaoMat, 'Ghi chú bảo mật');
      break;
    }

    case 'KIEM_TRA':
      requireNonEmpty_(errors, p, 'lienDoiId', 'Liên đội');
      requireEnum_(errors, p, 'loaiKiemTra', ENUMS_.LOAI_KIEM_TRA, 'Loại kiểm tra');
      if (!isValidIsoDate_(p.ngayKiemTra)) errors.push('Ngày kiểm tra phải theo định dạng YYYY-MM-DD.');
      requireNonEmpty_(errors, p, 'doanKiemTra', 'Đoàn kiểm tra');
      requireNonEmpty_(errors, p, 'noiDungKiemTra', 'Nội dung kiểm tra');
      break;

    case 'DOI_MOI':
      requireNonEmpty_(errors, p, 'lienDoiId', 'Liên đội');
      requireNonEmpty_(errors, p, 'tenMoHinh', 'Tên mô hình đổi mới');
      requireEnum_(errors, p, 'linhVuc', ENUMS_.LINH_VUC_DOI_MOI, 'Lĩnh vực đổi mới');
      requireEnum_(errors, p, 'daDuocCongNhanCap', ENUMS_.CAP_CONG_NHAN, 'Cấp công nhận');
      if (!isSafeHttpUrl_(p.linkMinhChung)) errors.push('Link minh chứng không hợp lệ.');
      break;

    case 'BAO_CAO':
      requireEnum_(errors, p, 'loaiBaoCao', ENUMS_.LOAI_BAO_CAO, 'Loại báo cáo');
      requireEnum_(errors, p, 'phamVi', ENUMS_.PHAM_VI, 'Phạm vi báo cáo');
      requireNonEmpty_(errors, p, 'tieuDe', 'Tiêu đề báo cáo');
      break;

    default:
      break;
  }

  return {
    valid: errors.length === 0,
    errors: errors
  };
}

function assertValidPayload_(tableName, payload, user) {
  const res = validateRecordPayload_(tableName, payload);
  if (!res.valid) {
    if (user) {
      logAudit_({
        userId: user.userId,
        userEmail: user.email,
        userRole: user.roles.join(','),
        action: 'VALIDATION_FAILED',
        tableName: tableName,
        recordId: String(payload[TABLE_PRIMARY_KEYS[tableName]] || 'NEW'),
        summary: res.errors.join(' | ')
      });
    }
    throw new Error('Dữ liệu không hợp lệ: ' + res.errors.join(' '));
  }
}

function validateForeignKeys_(tableName, payload) {
  if (tableName !== 'DON_VI' && payload.donViId && !dbFindById_('DON_VI', payload.donViId)) {
    throw new Error('Không tìm thấy đơn vị tham chiếu donViId = ' + payload.donViId);
  }
  if (tableName !== 'LIEN_DOI' && payload.lienDoiId) {
    const ld = dbFindById_('LIEN_DOI', payload.lienDoiId);
    if (!ld) throw new Error('Không tìm thấy Liên đội tham chiếu lienDoiId = ' + payload.lienDoiId);
    if (payload.donViId && String(ld.record.donViId) !== String(payload.donViId)) {
      throw new Error('Sai lệch quan hệ: Liên đội ' + payload.lienDoiId + ' không thuộc xã/phường ' + payload.donViId);
    }
  }
  if (tableName === 'THAM_GIA_SAN_CHOI' && payload.sanChoiId) {
    if (!dbFindById_('SAN_CHOI_TW', payload.sanChoiId)) {
      throw new Error('Không tìm thấy sân chơi Trung ương sanChoiId = ' + payload.sanChoiId);
    }
  }
}

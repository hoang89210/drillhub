/**
 * The Excel template (canonical sheet + column names, DECISIONS #2). Headers are matched by
 * name (any order, extra columns ignored), trimmed and case-insensitive; see headerKey().
 */
export type ColType = "string" | "number" | "integer" | "date" | "shift" | "rigStatus" | "crs" | "spt";

export interface ColSpec {
  key: string;
  header: string; // canonical header in the template (DECISIONS #2)
  aliases: string[]; // extra aliases (Vietnamese labels, English), matched after normLabel()
  type: ColType;
  required: boolean;
  min?: number;
  max?: number;
  maxLen?: number;
  /** min is exclusive (value must be > min). */
  minExclusive?: boolean;
  /** max decimals allowed by the DB column (numeric(8,2) => 2); extra precision is rounded. */
  label?: string; // human label for docs/UI
}

export interface SheetSpec {
  key: "rigs" | "boreholes" | "sessions" | "soil" | "spt" | "core";
  name: string;
  aliases: string[];
  required: boolean;
  columns: ColSpec[];
}

/** numeric(8,2) upper bound used by depth columns in drill.* */
const DEPTH_MAX = 999_999.99;

const holeRef: ColSpec = { key: "boreholeCode", header: "ma_ho", label: "Mã hố", aliases: ["mã hố", "ma ho khoan", "ma lo khoan", "borehole", "borehole id", "hole id"], type: "string", required: true, maxLen: 50 };
const rigRef: ColSpec = { key: "rigCode", header: "ma_may", label: "Mã máy", aliases: ["mã máy", "may khoan", "rig", "rig code", "rig id"], type: "string", required: true, maxLen: 50 };
const fromCol: ColSpec = { key: "fromDepth", header: "tu_do_sau", label: "Từ độ sâu (m)", aliases: ["từ (m)", "tu", "từ độ sâu", "from", "depth from"], type: "number", required: true, min: 0, max: 3000 };
const toCol: ColSpec = { key: "toDepth", header: "den_do_sau", label: "Đến độ sâu (m)", aliases: ["đến (m)", "den", "đến độ sâu", "to", "depth to"], type: "number", required: true, min: 0, max: 3000 };

/**
 * Excel template — DECISIONS.md #2 (sheet + column names are the canonical snake_case ones).
 * Rigs, Boreholes, DrillSessions must be present (DECISIONS #3); SoilLayers / SPT are optional
 * (lead 12:07, sessions-only daily upload). CoreRQD is a legacy optional sheet. Aliases are only used when IMPORT_ACCEPT_ALIASES=1.
 */
export const SHEETS: SheetSpec[] = [
  {
    key: "rigs",
    name: "Rigs",
    aliases: ["máy khoan", "may", "danh sach may"],
    required: true,
    columns: [
      { ...rigRef, key: "code" },
      { key: "rigType", header: "loai_may", label: "Loại máy", aliases: ["loại máy", "model", "kieu may"], type: "string", required: false, maxLen: 100 },
      { key: "supplier", header: "nha_cung_cap", label: "Nhà cung cấp", aliases: ["nhà cung cấp", "supplier", "vendor"], type: "string", required: false, maxLen: 200 },
      { key: "iotDeviceId", header: "iot_device_id", label: "Mã thiết bị IoT", aliases: ["device id", "ma thiet bi iot"], type: "string", required: false, maxLen: 100 },
      { key: "status", header: "trang_thai", label: "Trạng thái", aliases: ["trạng thái", "status"], type: "rigStatus", required: false },
    ],
  },
  {
    key: "boreholes",
    name: "Boreholes",
    aliases: ["hố khoan", "lo khoan", "borehole", "danh sach ho khoan"],
    required: true,
    columns: [
      { ...holeRef, key: "code" },
      { key: "x", header: "x", label: "X (kinh độ nếu WGS84)", aliases: ["kinh độ", "lon", "lng", "longitude"], type: "number", required: true },
      { key: "y", header: "y", label: "Y (vĩ độ nếu WGS84)", aliases: ["vĩ độ", "lat", "latitude"], type: "number", required: true },
      { key: "crs", header: "he_toa_do", label: "Hệ toạ độ (WGS84|VN2000)", aliases: ["hệ toạ độ", "he toa do", "crs"], type: "crs", required: false },
      { key: "elevation", header: "cao_do", label: "Cao độ (m)", aliases: ["cao độ", "elevation"], type: "number", required: false, min: -500, max: 9000 },
      { key: "designDepth", header: "do_sau_thiet_ke", label: "Độ sâu thiết kế (m)", aliases: ["độ sâu thiết kế", "chieu sau thiet ke", "design depth"], type: "number", required: true, min: 0, minExclusive: true, max: 3000 },
      { key: "plannedStart", header: "ngay_bat_dau_ke_hoach", label: "Ngày bắt đầu KH", aliases: ["kế hoạch bắt đầu", "planned start"], type: "date", required: false },
      { key: "plannedEnd", header: "ngay_ket_thuc_ke_hoach", label: "Ngày kết thúc KH", aliases: ["kế hoạch kết thúc", "planned end"], type: "date", required: false },
      { key: "groundwaterDepth", header: "muc_nuoc_ngam", label: "Mực nước ngầm (m)", aliases: ["mực nước ngầm", "groundwater"], type: "number", required: false, min: 0, max: 500 },
      { key: "chainage", header: "ly_trinh", label: "Lý trình", aliases: ["lý trình", "chainage"], type: "string", required: false, maxLen: 50 },
      { key: "siteCode", header: "khu_vuc", label: "Khu vực", aliases: ["khu vực", "site"], type: "string", required: false, maxLen: 50 },
    ],
  },
  {
    key: "sessions",
    name: "DrillSessions",
    aliases: ["ca khoan", "sessions", "drill sessions", "nhat ky khoan"],
    required: true,
    columns: [
      { key: "date", header: "ngay", label: "Ngày", aliases: ["ngày", "date", "ngay khoan"], type: "date", required: true },
      { key: "shift", header: "ca", label: "Ca (1|2)", aliases: ["shift"], type: "shift", required: false },
      rigRef,
      holeRef,
      fromCol,
      toCol,
      { key: "runHours", header: "gio_chay", label: "Giờ chạy", aliases: ["giờ chạy", "run hours"], type: "number", required: true, min: 0, max: 24 },
      { key: "downHours", header: "gio_dung", label: "Giờ dừng", aliases: ["giờ dừng", "down hours", "stop hours"], type: "number", required: false, min: 0, max: 24 },
      { key: "downReason", header: "ly_do_dung", label: "Lý do dừng", aliases: ["lý do dừng", "reason"], type: "string", required: false, maxLen: 300 },
      { key: "recoveryPct", header: "core_recovery_pct", label: "Core recovery (%)", aliases: ["core recovery", "tcr"], type: "number", required: false, min: 0, max: 100 },
      { key: "rqd", header: "rqd_pct", label: "RQD (%)", aliases: ["rqd"], type: "number", required: false, min: 0, max: 100 },
      { key: "note", header: "ghi_chu", label: "Ghi chú", aliases: ["ghi chú", "note"], type: "string", required: false, maxLen: 1000 },
    ],
  },
  {
    key: "soil",
    name: "SoilLayers",
    aliases: ["địa tầng", "soil", "soil layers", "dia tang spt"],
    required: false, // lead 12:07: optional (sessions-only daily upload)
    columns: [
      holeRef,
      fromCol,
      toCol,
      { key: "description", header: "mo_ta_dat", label: "Mô tả đất", aliases: ["mô tả đất", "mo ta", "description"], type: "string", required: true, maxLen: 1000 },
      { key: "layerCode", header: "ky_hieu_lop", label: "Ký hiệu lớp", aliases: ["ký hiệu lớp", "layer", "lop"], type: "string", required: false, maxLen: 30 },
      // legacy (QA fixtures v0): SPT N on the layer row -> stored as an SPT test at the layer top
      { key: "legacySpt", header: "SPT N", label: "SPT N (cũ)", aliases: [], type: "spt", required: false },
    ],
  },
  {
    key: "spt",
    name: "SPT",
    aliases: ["spt test", "thi nghiem spt"],
    required: false, // lead 12:07: optional (sessions-only daily upload)
    columns: [
      holeRef,
      { key: "depth", header: "do_sau", label: "Độ sâu (m)", aliases: ["độ sâu", "depth"], type: "number", required: true, min: 0, max: 3000 },
      { key: "n1", header: "n1", aliases: [], type: "integer", required: false, min: 0, max: 100 },
      { key: "n2", header: "n2", aliases: [], type: "integer", required: false, min: 0, max: 100 },
      { key: "n3", header: "n3", aliases: [], type: "integer", required: false, min: 0, max: 100 },
      { key: "n", header: "N", aliases: ["spt n", "n30"], type: "spt", required: false },
      { key: "note", header: "ghi_chu", label: "Ghi chú", aliases: ["ghi chú", "note"], type: "string", required: false, maxLen: 1000 },
    ],
  },
  {
    key: "core",
    name: "CoreRQD",
    aliases: ["core rqd", "core", "lay mau"],
    required: false, // legacy sheet (QA fixtures v0); the template puts core % on DrillSessions
    columns: [
      holeRef,
      fromCol,
      toCol,
      { key: "recoveryPct", header: "core_recovery_pct", label: "Core recovery (%)", aliases: ["core recovery", "tcr", "ty le mau"], type: "number", required: true, min: 0, max: 100 },
      { key: "rqd", header: "rqd_pct", label: "RQD (%)", aliases: ["rqd"], type: "number", required: false, min: 0, max: 100 },
    ],
  },
];

export { DEPTH_MAX };

/** Normalise a header/sheet label: NFC, lower, đ→d, strip diacritics, drop "(...)" units, collapse spaces. */
export function normLabel(s: unknown): string {
  return String(s ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Header / sheet-name matching key. DECISIONS #2 + QA (v07 accept, b13 reject): trim, NFC,
 * case-insensitive, internal whitespace collapsed — but diacritics are significant
 * ("ma_hố" ≠ "ma_ho") and no synonyms, so a renamed column is a structural error.
 */
export function headerKey(s: unknown): string {
  return String(s ?? "")
    .normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Tolerant alias matching (Vietnamese labels, English names) is OFF by default because the
 * template is locked; set IMPORT_ACCEPT_ALIASES=1 to accept the aliases listed above.
 */
export function acceptAliases(): boolean {
  return process.env.IMPORT_ACCEPT_ALIASES === "1";
}

export function columnKeysFor(col: ColSpec): Set<string> {
  if (!acceptAliases()) return new Set([headerKey(col.header)]);
  return new Set([headerKey(col.header), normLabel(col.header), ...col.aliases.map(normLabel)]);
}

export function sheetMatches(spec: SheetSpec, name: string): boolean {
  if (headerKey(spec.name) === headerKey(name)) return true;
  if (!acceptAliases()) return false;
  const n = normLabel(name);
  return normLabel(spec.name) === n || spec.aliases.map(normLabel).includes(n);
}

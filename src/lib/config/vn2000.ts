/**
 * VN-2000 parameters for Hà Nội (lead 12:07, DECISIONS "Bổ sung 12:27" #5): central meridian
 * 105°00′, 3° zone, k0 = 0.9999 (VN-2000 3° zone convention), false easting 500 000 m.
 * Conversion is DISABLED in the MVP: VN2000 rows are stored raw (raw_x/raw_y, location NULL)
 * with the warning "VN2000 chưa chuyển đổi". Enabling needs PROJ-grade 7-parameter datum
 * transformation (towgs84) validated against surveyed control points — not just these constants.
 */
export const VN2000_HANOI = {
  enabled: false,
  name: "VN-2000 / Hà Nội (múi 3°, KTT 105°00′)",
  centralMeridianDeg: 105.0,
  zoneWidthDeg: 3,
  scaleFactor: 0.9999,
  falseEastingM: 500_000,
  falseNorthingM: 0,
  ellipsoid: "WGS84",
  // Official VN-2000 -> WGS84 7 parameters (Thông tư 973/2001/TT-TCĐC), for reference only.
  towgs84: [-191.90441429, -39.30318279, -111.45032835, -0.00928836, 0.01975479, -0.00427372, 0.252906278],
  proj4: "+proj=tmerc +lat_0=0 +lon_0=105 +k=0.9999 +x_0=500000 +y_0=0 +ellps=WGS84 +towgs84=-191.90441429,-39.30318279,-111.45032835,-0.00928836,0.01975479,-0.00427372,0.252906278 +units=m +no_defs",
} as const;

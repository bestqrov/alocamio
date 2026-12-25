// Generated from real border/coast coordinates (whole national territory, Sahara included) and the seeded
// cities (apps/api migration phase3_requests). Equirectangular projection, x scaled by cos(28°).
export const MAP_W = 600;
export const MAP_H = 639;
export const MOROCCO_PATH =
  'M416.8 16.6L421.4 17L436.4 12.9L438.6 20.6L451.8 32.4L472.5 40L488.2 38.4L510.7 41.7L522.5 37.2L523.9 41.7L549.6 44.9L564.3 61.5L566.1 76.8L568.6 101.1L578.6 131.4L585.7 153.7L585 165.8L546.4 177.9L507.1 192.1L464.3 218.4L432.1 234.6L400 254.8L360.7 268.9L321.4 279.1L318.6 303.3L318.6 345L318.9 360.3L318.9 412.5L200 412.5L200 515.6L178.6 533.8L164.3 601.4L22.1 601.4L18.6 618.8L24.3 592.5L41.1 562.2L50 533.8L58.9 505.5L82.1 473.2L100 440.8L111.4 407.3L142.9 380.2L167.1 334.1L232.1 313.8L250 291.2L265.4 275.8L282.1 250.7L285 233.8L278.6 214.3L279.6 189.7L298.6 157.7L310.7 137.5L325 119.3L357.1 105.2L384.6 88.2L392.9 78.5L405.4 52.6L408.9 40.8L413.2 29.9L416.8 16.6Z';

/** slug → SVG position, same projection as the outline. */
export const CITY_POINTS: Record<string, { x: number; y: number }> = {
  'casablanca': { x: 357.5, y: 106.2 },
  'rabat': { x: 384.2, y: 88.1 },
  'sale': { x: 385.8, y: 86.8 },
  'temara': { x: 381.9, y: 91.9 },
  'kenitra': { x: 393.6, y: 78.4 },
  'mohammedia': { x: 364.9, y: 101.6 },
  'el-jadida': { x: 325, y: 120.1 },
  'settat': { x: 356.6, y: 129.4 },
  'berrechid': { x: 357.6, y: 118.7 },
  'khouribga': { x: 381.9, y: 134.2 },
  'beni-mellal': { x: 401.8, y: 156.2 },
  'marrakech': { x: 343.5, y: 184.8 },
  'safi': { x: 298.7, y: 157.8 },
  'essaouira': { x: 280, y: 189.7 },
  'agadir': { x: 285.8, y: 233.4 },
  'inezgane': { x: 288, y: 236.4 },
  'taroudant': { x: 311.5, y: 231.7 },
  'tiznit': { x: 281, y: 263 },
  'guelmim': { x: 269.4, y: 291.7 },
  'laayoune': { x: 158.5, y: 367 },
  'dakhla': { x: 58.6, y: 506.2 },
  'ouarzazate': { x: 382.4, y: 213.6 },
  'errachidia': { x: 470.5, y: 172.6 },
  'fes': { x: 450, y: 87.6 },
  'meknes': { x: 430.5, y: 93.3 },
  'ifrane': { x: 446.1, y: 108.3 },
  'taza': { x: 485.4, y: 80.5 },
  'tanger': { x: 420.2, y: 17.8 },
  'tetouan': { x: 437.1, y: 24.7 },
  'larache': { x: 408.7, y: 40.7 },
  'al-hoceima': { x: 488, y: 38.4 },
  'nador': { x: 523.8, y: 41.7 },
  'oujda': { x: 560.4, y: 61.4 },
  'berkane': { x: 545.7, y: 51.8 },
};

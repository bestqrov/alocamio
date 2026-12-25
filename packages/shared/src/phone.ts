/**
 * Normalises a Moroccan phone number to E.164 (+212XXXXXXXXX).
 * Accepts 0612345678, 06 12 34 56 78, +212612345678, 00212612345678, 212612345678.
 * Returns null when the input is not a valid Moroccan mobile/landline number.
 */
export function normalizeMoroccanPhone(input: string): string | null {
  const compact = input.replace(/[\s.\-()]/g, '');
  let national: string;
  if (/^\+212\d{9}$/.test(compact)) national = compact.slice(4);
  else if (/^00212\d{9}$/.test(compact)) national = compact.slice(5);
  else if (/^212\d{9}$/.test(compact)) national = compact.slice(3);
  else if (/^0\d{9}$/.test(compact)) national = compact.slice(1);
  else return null;
  // Moroccan numbers start with 5 (landline), 6 or 7 (mobile), 8 (VoIP/non-geo).
  if (!/^[5-8]\d{8}$/.test(national)) return null;
  return `+212${national}`;
}

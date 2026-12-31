// Deterministic field extraction from a short Darija / Arabic / French message (spec §5).
// Zod-free so the browser can run it live while the user corrects the text.
// Rules: never guess. A value is "high" confidence only when the wording makes it unambiguous;
// anything else is returned as a suggestion the user must confirm, or listed in `unclear`.

export type Confidence = 'high' | 'low';
export interface Field<T> {
  value: T;
  confidence: Confidence;
}

export type VoiceIntent = 'request' | 'trip';
export type Unclear =
  | 'no_city_found'
  | 'cities_without_direction'
  | 'too_many_cities'
  | 'date_unclear'
  | 'several_dates'
  | 'several_weights'
  | 'weight_unclear'
  | 'intent_unclear'
  | 'fridge_or_refrigerated';

export interface Extraction {
  intent: Field<VoiceIntent> | null;
  pickupCity: Field<string> | null;
  dropoffCity: Field<string> | null;
  /** All cities heard, in order, so the user can reassign them. */
  cities: string[];
  date: Field<string> | null;
  weightKg: Field<number> | null;
  vehicleCategory: Field<string> | null;
  cargoCategories: string[];
  isReturn: boolean;
  vehicleEmpty: boolean;
  unclear: Unclear[];
}

// ---------------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------------

/** Lower-case, strip Latin accents and Arabic diacritics/tatweel, unify alef/ya/ta marbuta forms. */
export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // Latin accents
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '') // tashkeel, superscript alef, tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ڭگ]/g, 'ك')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[’`´]/g, "'")
    .replace(/(\d)[.,](?=\d)/g, '$1\u0001') // keep decimals such as 1,5 or 2.5
    .replace(/[،,.!?؟;:()"«»\-_/\\]+/g, (m) => (m.includes('/') ? '/' : ' '))
    .replace(/\u0001/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
// Lexicons (normalised forms). Keys are the city slugs seeded in the database.
// ---------------------------------------------------------------------------

export const CITY_ALIASES: Record<string, string[]> = {
  casablanca: ['casablanca', 'casa', 'kaza', 'kazablanka', 'dar lbida', 'dar el beida', 'darbida', 'الدار البيضاء', 'الدارالبيضاء', 'دار البيضاء', 'كازا', 'كازابلانكا', 'البيضاء', 'الدار لبيضا', 'الدار البيضا'],
  rabat: ['rabat', 'rbat', 'الرباط', 'رباط'],
  sale: ['sale', 'sla', 'سلا'],
  temara: ['temara', 'tmara', 'تمارة', 'تماره'],
  kenitra: ['kenitra', 'qnitra', 'knitra', 'القنيطرة', 'القنيطره', 'قنيطرة', 'قنيطره'],
  mohammedia: ['mohammedia', 'mohamedia', 'fdala', 'المحمدية', 'المحمديه', 'محمدية', 'محمديه'],
  'el-jadida': ['el jadida', 'eljadida', 'jadida', 'ljadida', 'الجديدة', 'الجديده', 'جديدة', 'جديده'],
  settat: ['settat', 'stat', 'سطات'],
  berrechid: ['berrechid', 'berchid', 'برشيد'],
  khouribga: ['khouribga', 'khribga', 'خريبكة', 'خريبكه', 'خريبڭة'],
  'beni-mellal': ['beni mellal', 'benimellal', 'bni mellal', 'بني ملال'],
  marrakech: ['marrakech', 'marrakesh', 'marakech', 'mrakch', 'mrrakch', 'mraksh', 'مراكش', 'مراكيش'],
  safi: ['safi', 'asfi', 'آسفي', 'اسفي', 'سافي'],
  essaouira: ['essaouira', 'souira', 'swira', 'الصويرة', 'الصويره', 'صويرة', 'صويره'],
  agadir: ['agadir', 'gadir', 'أكادير', 'اكادير', 'اكدير', 'أڭادير'],
  inezgane: ['inezgane', 'inzgan', 'انزكان', 'إنزكان'],
  taroudant: ['taroudant', 'taroudannt', 'تارودانت'],
  'ait-melloul': ['ait melloul', 'ait mloul', 'ait mellul', 'ايت ملول', 'أيت ملول'],
  dcheira: ['dcheira', 'dchira', 'الدشيرة', 'الدشيره', 'دشيرة'],
  tiznit: ['tiznit', 'تيزنيت'],
  guelmim: ['guelmim', 'goulmim', 'كلميم', 'ڭلميم'],
  laayoune: ['laayoune', 'layoune', 'laayoun', 'العيون'],
  dakhla: ['dakhla', 'الداخلة', 'الداخله', 'داخلة'],
  ouarzazate: ['ouarzazate', 'warzazat', 'ورزازات'],
  errachidia: ['errachidia', 'rachidia', 'الرشيدية', 'الرشيديه', 'رشيدية'],
  fes: ['fes', 'fez', 'fass', 'فاس'],
  meknes: ['meknes', 'meknass', 'mknas', 'مكناس'],
  ifrane: ['ifrane', 'ifran', 'افران', 'إفران'],
  taza: ['taza', 'تازة', 'تازه'],
  tanger: ['tanger', 'tangier', 'tanja', 'tangier', 'طنجة', 'طنجه'],
  tetouan: ['tetouan', 'tetuan', 'titwan', 'تطوان'],
  larache: ['larache', 'l3rayech', 'laraich', 'العرائش', 'العرايش'],
  'al-hoceima': ['al hoceima', 'alhoceima', 'hoceima', 'l7oceima', 'الحسيمة', 'الحسيمه'],
  nador: ['nador', 'الناظور', 'ناظور', 'الناضور'],
  oujda: ['oujda', 'wjda', 'وجدة', 'وجده'],
  berkane: ['berkane', 'brkan', 'بركان'],
};

const VEHICLE_ALIASES: [string, string[]][] = [
  ['REFRIGERATED_TRUCK', ['camion frigo', 'camion frigorifique', 'frigorifique', 'refrigere', 'كاميو فريكو', 'كاميون فريكو', 'شاحنة مبردة', 'شاحنه مبرده', 'مبردة', 'مبرده', 'مبرد']],
  ['SEMI_TRAILER', ['semi remorque', 'semi', 'remorque', 'سمي رموك', 'سيمي رموك', 'رموك', 'ريموك']],
  ['HEAVY_TRUCK', ['poids lourd', 'gros camion', 'شاحنة كبيرة', 'كاميو كبير', 'كاميون كبير']],
  ['TRIPORTEUR', ['triporteur', 'tribortor', 'تريبورتور', 'تري بورتور', 'موطور تريبورتور']],
  ['SMALL_UTILITY', ['fourgonnette', 'fourgonette', 'farkonet', 'farkonit', 'فاركونيت', 'فركونيت', 'فاركونيط', 'kangoo', 'kango', 'كونكو', 'partner', 'berlingo', 'بارتنير']],
  ['PICKUP', ['pickup', 'pick up', 'pick-up', 'بيكوب', 'بيك اب', 'بيكاب']],
  ['FOURGON', ['fourgon', 'fourgo', 'فوركو', 'فورڭو', 'فورغو', 'transit', 'ترانزيت', 'master', 'ماستر', 'sprinter']],
  ['CAMIONNETTE', ['camionnette', 'camionette', 'كاميونيت', 'كاميونيط', 'honda', 'هوندا', 'هونضا', 'mitsubishi canter', 'canter', 'كانتر']],
  ['TRUCK', ['camion', 'kamio', 'kamion', 'كاميو', 'كاميون', 'شاحنة', 'شاحنه', 'طوبيس']],
  // "موطور" also means an engine: left out, never guessed.
  ['MOTORCYCLE', ['moto', 'motos', 'motocycle', 'scooter', 'سكوتر', 'دراجة نارية']],
];

/** "Fruits de mer" is not fruit: these phrases are read before the fresh-produce words. */
const SEAFOOD_PHRASES = ['fruits de mer', 'فواكه البحر'];

const CARGO_ALIASES: [string, string[]][] = [
  ['MOVING', ['demenagement', 'demenager', 'tr7il', 't7wil', 'رحيل', 'ترحال', 'نرحل', 'تحويل الدار', 'نحول الدار', 'حوايج الدار']],
  ['FURNITURE', ['meuble', 'meubles', 'mobilia', 'mobilier', 'salon', 'canape', 'armoire', 'lit', 'اثاث', 'أثاث', 'موبليا', 'صالون', 'فوطاي', 'خزانة', 'دولاب', 'ناموسية', 'سداري']],
  ['APPLIANCES', ['machine a laver', 'lave linge', 'cuisiniere', 'television', 'tele', 'climatiseur', 'ماشينة', 'تلفزة', 'تلفاز', 'كوزينيير', 'كليماتيزور']],
  ['CONSTRUCTION_MATERIALS', ['ciment', 'brique', 'briques', 'sable', 'carrelage', 'fer', 'beton', 'سيمة', 'سيما', 'سيمه', 'ياجور', 'الياجور', 'رملة', 'رمله', 'زليج', 'حديد', 'لاجور']],
  ['FRESH_PRODUCE', ['legumes', 'fruits', 'khodra', 'خضرة', 'خضره', 'خضر', 'فواكه', 'ماطيشة', 'ماطيشه', 'بطاطا', 'ليمون']],
  ['FROZEN', ['surgele', 'surgeles', 'congele', 'congeles', 'مجمد', 'مجمدات', 'مجلد', 'مثلج']],
  ['FISH_SEAFOOD', ['poisson', 'poissons', 'sardine', 'sardines', 'crevettes', 'poulpe', '7out', 'l7out', 'hout', 'حوت', 'سمك', 'سردين', 'قمرون', 'كروفيت', ...SEAFOOD_PHRASES]],
  ['AGRICULTURAL', ['fourrage', 'paille', 'ble', 'orge', 'engrais', 'علف', 'تبن', 'قمح', 'شعير', 'زرع', 'سماد', 'غبار']],
  ['PARCELS', ['carton', 'cartons', 'colis', 'paquet', 'paquets', 'كرطونة', 'كرطونه', 'كراطن', 'كراطين', 'طرود', 'طرد', 'باكية', 'باكيات']],
  ['DOCUMENTS', ['document', 'documents', 'papiers', 'dossier', 'enveloppe', 'وثيقة', 'وثيقه', 'وثائق', 'وراق', 'اوراق', 'ملف', 'ظرف']],
  ['SHOPPING', ['courses', 'epicerie', 'takdya', 'تقضية', 'تقضيه', 'مشتريات', 'ماكلة', 'ماكله', 'وجبة', 'وجبه']],
  ['TEXTILES', ['tissu', 'tissus', 'textile', 'vetements', 'ثوب', 'تواب', 'ملابس', 'حوايج']],
  ['MACHINERY', ['machine', 'machines', 'moteur', 'groupe electrogene', 'ماكينة', 'ماكينه', 'ماكينات', 'موطور', 'آلة', 'الة']],
];

/** "Fridge": the appliance or a refrigerated truck? Never decided automatically. */
const FRIDGE_WORDS = ['frigo', 'فريكو', 'فريجيدير', 'ثلاجة', 'ثلاجه', 'تلاجة', 'تلاجه', 'refrigerateur'];

const TO_WORDS = new Set(['الي', 'لي', 'حتي', 'تال', 'l', 'li', 'lel', 'lil', 'a', 'vers', 'pour', 'jusqu', 'jusqua', 'jusqu\'a', 'tal', 'hta', '7ta', 'l\'']);
const FROM_WORDS = new Set(['من', 'في', 'mn', 'men', 'min', 'de', 'du', 'depuis', 'f', 'fi', 'b', 'mel', 'mal', 'd\'']);
/** One-letter Arabic prefixes glued to a city: ف/ب = in/at (origin), ل = to (destination). */
const PREFIX_DIRECTION: Record<string, 'from' | 'to'> = { ف: 'from', ب: 'from', ل: 'to' };

const TRIP_WORDS = ['خاوي', 'خاويه', 'خاوية', 'khawi', 'khawya', 'khawia', 'vide', 'راجع', 'راجعه', 'rajea', 'raje3', 'retour', 'رجوع', 'place libre', 'بلاصة خاوية', 'عندي بلاصه', 'disponible'];
const RETURN_WORDS = ['راجع', 'راجعه', 'rajea', 'raje3', 'retour', 'رجوع', 'روتور'];
const EMPTY_WORDS = ['خاوي', 'خاويه', 'خاوية', 'khawi', 'khawya', 'khawia', 'vide'];
const REQUEST_WORDS = ['بغيت', 'بغينا', 'bghit', 'bghina', 'نصيفط', 'نصيفت', 'nsift', 'nsifet', 'nsifte', 'نحول', 'n7ewel', 'نوصل', 'je veux', 'j\'ai besoin', 'besoin', 'envoyer', 'livrer', 'transporter', 'شي واحد يديلي', 'خاصني', 'khasni', 'عندي سلعه', 'عندي سلعة', '3andi sel3a', 'demenag', 'رحيل', 'نرحل'];

// ---------------------------------------------------------------------------
// Matching helpers
// ---------------------------------------------------------------------------

interface CityHit {
  slug: string;
  index: number; // token index of the first token
  direction: 'from' | 'to' | null;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whole-phrase test on normalised text (Latin word boundaries; Arabic phrases may carry a glued prefix). */
function hasPhrase(text: string, phrase: string): boolean {
  const p = normalizeText(phrase);
  if (/[a-z0-9]/.test(p)) return new RegExp(`(^|[^a-z0-9'])${escape(p)}($|[^a-z0-9])`).test(text);
  return new RegExp(`(^|\\s)[وفلب]?(ال)?${escape(p.replace(/^ال/, ''))}($|\\s)`).test(text) || text.includes(p);
}

const NORMALISED_CITIES: [string, string[][]][] = Object.entries(CITY_ALIASES).map(([slug, list]) => [slug, list.map((a) => normalizeText(a).split(' '))]);

function findCities(tokens: string[]): CityHit[] {
  const hits: CityHit[] = [];
  for (let i = 0; i < tokens.length; i++) {
    let best: { slug: string; len: number; prefix: string } | null = null;
    for (const [slug, aliases] of NORMALISED_CITIES) {
      for (const words of aliases) {
        if (i + words.length > tokens.length) continue;
        const first = tokens[i]!;
        let prefix = '';
        let ok = false;
        if (first === words[0]) ok = true;
        else if (/^[\u0600-\u06ff]/.test(first)) {
          // Glued Arabic prefixes: ف/ل/ب/و, optionally followed by the article (e.g. "للدار", "فالرباط").
          const m = /^(و)?([فلب])?(ال|ل)?(.*)$/.exec(first);
          const rest = m?.[4] ?? '';
          const target = words[0]!.replace(/^ال/, '');
          if (rest && (rest === target || rest === words[0])) {
            ok = true;
            prefix = m?.[2] ?? (m?.[3] === 'ل' && !m?.[2] ? 'ل' : '');
          }
        }
        if (!ok) continue;
        if (words.slice(1).every((w, k) => tokens[i + 1 + k] === w) && (!best || words.length > best.len)) best = { slug, len: words.length, prefix };
      }
    }
    if (!best) continue;
    const prev = tokens[i - 1];
    const prev2 = tokens[i - 2];
    let direction: 'from' | 'to' | null = best.prefix ? (PREFIX_DIRECTION[best.prefix] ?? null) : null;
    if (!direction && prev) {
      if (TO_WORDS.has(prev) || (prev === 'a' && prev2 !== 'de')) direction = 'to';
      else if (FROM_WORDS.has(prev)) direction = 'from';
    }
    if (!hits.some((h) => h.slug === best!.slug)) hits.push({ slug: best.slug, index: i, direction });
    i += best.len - 1;
  }
  return hits;
}

const WEEKDAYS: [number, string[]][] = [
  [1, ['lundi', 'الاثنين', 'الاتنين', 'التنين', 'tnin', 'letnin', 'ltnin']],
  [2, ['mardi', 'الثلاثاء', 'التلات', 'تلات', 'tlat', 'ttlat', 'ltlat']],
  [3, ['mercredi', 'الاربعاء', 'الاربع', 'لاربع', 'larb3', 'larbe3', 'larba']],
  [4, ['jeudi', 'الخميس', 'لخميس', 'lkhmis', 'lekhmis', 'khmis']],
  [5, ['vendredi', 'الجمعه', 'الجمعة', 'جمعه', 'jem3a', 'jm3a', 'jemaa', 'ljem3a']],
  [6, ['samedi', 'السبت', 'سبت', 'sebt', 'ssebt', 'essebt']],
  [0, ['dimanche', 'الاحد', 'لحد', 'الحد', 'l7ed', 'l7ad', 'lhed']],
];
const MONTHS: [number, string[]][] = [
  [1, ['janvier', 'يناير', 'جانفي']],
  [2, ['fevrier', 'فبراير']],
  [3, ['mars', 'مارس']],
  [4, ['avril', 'ابريل', 'أبريل']],
  [5, ['mai', 'ماي']],
  [6, ['juin', 'يونيو']],
  [7, ['juillet', 'يوليوز', 'يوليو']],
  [8, ['aout', 'غشت', 'اغسطس']],
  [9, ['septembre', 'شتنبر', 'سبتمبر']],
  [10, ['octobre', 'اكتوبر', 'أكتوبر']],
  [11, ['novembre', 'نونبر', 'نوفمبر']],
  [12, ['decembre', 'دجنبر', 'ديسمبر']],
];

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (today: string, n: number) => ymd(new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000));

function findDates(text: string, tokens: string[], today: string): { values: Field<string>[]; unclear: boolean } {
  const values: Field<string>[] = [];
  let unclear = false;
  const push = (value: string, confidence: Confidence) => {
    if (!values.some((v) => v.value === value)) values.push({ value, confidence });
  };

  const afterTomorrow = ['بعد غدا', 'بعد غدوا', 'ba3d ghda', 'ba3d ghedda', 'apres demain', 'apres-demain'];
  const tomorrow = ['غدا', 'غدوا', 'غدوة', 'ghda', 'ghedda', 'ghadda', 'gheda', 'ghdwa', 'demain'];
  const todayWords = ['اليوم', 'ليوم', 'lyoum', 'lyom', 'lyouma', 'aujourd\'hui', 'aujourdhui', 'had nhar', 'هاد النهار'];
  let rest = text;
  for (const p of afterTomorrow) if (hasPhrase(rest, p)) {
    push(addDays(today, 2), 'high');
    rest = rest.replace(normalizeText(p), ' ');
  }
  if (tomorrow.some((p) => hasPhrase(rest, p))) push(addDays(today, 1), 'high');
  if (todayWords.some((p) => hasPhrase(rest, p))) push(today, 'high');

  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  for (const [day, words] of WEEKDAYS) {
    if (!words.some((w) => tokens.includes(normalizeText(w)) || tokens.some((tk) => tk === `ف${normalizeText(w)}` || tk === `نهار${normalizeText(w)}`))) continue;
    const diff = (day - dow + 7) % 7;
    // Naming today's weekday could mean today or next week: ask.
    push(addDays(today, diff === 0 ? 7 : diff), diff === 0 ? 'low' : 'high');
  }

  // 12/01, 12/01/2027, 12-1
  for (const m of text.matchAll(/(?:^|\s)(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?=\s|$)/g)) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    let y = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : Number(today.slice(0, 4));
    let iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (Number.isNaN(Date.parse(`${iso}T00:00:00Z`)) || ymd(new Date(`${iso}T00:00:00Z`)) !== iso) {
      unclear = true;
      continue;
    }
    if (!m[3] && iso < today) iso = `${++y}-${iso.slice(5)}`;
    if (iso < today) unclear = true;
    else push(iso, 'high');
  }
  // "12 janvier", "12 يناير"
  for (let i = 0; i < tokens.length - 1; i++) {
    const d = Number(tokens[i]);
    if (!Number.isInteger(d) || d < 1 || d > 31) continue;
    const month = MONTHS.find(([, names]) => names.some((n) => normalizeText(n) === tokens[i + 1]));
    if (!month) continue;
    let y = Number(today.slice(0, 4));
    let iso = `${y}-${String(month[0]).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (ymd(new Date(`${iso}T00:00:00Z`)) !== iso) {
      unclear = true;
      continue;
    }
    if (iso < today) iso = `${++y}-${iso.slice(5)}`;
    push(iso, 'high');
  }
  return { values, unclear };
}

const NUMBER_WORDS: Record<string, number> = {
  واحد: 1, وحده: 1, wa7ed: 1, wahed: 1, un: 1, une: 1,
  جوج: 2, زوج: 2, zouj: 2, jouj: 2, joj: 2, deux: 2,
  تلاته: 3, ثلاثه: 3, tlata: 3, trois: 3,
  ربعه: 4, اربعه: 4, reb3a: 4, rb3a: 4, quatre: 4,
  خمسه: 5, khamsa: 5, cinq: 5,
  سته: 6, stta: 6, six: 6,
  سبعه: 7, seb3a: 7, sept: 7,
  تمنيه: 8, tmnya: 8, huit: 8,
  تسعه: 9, tes3a: 9, neuf: 9,
  عشره: 10, '3echra': 10, dix: 10,
  نص: 0.5, nos: 0.5, nss: 0.5, demi: 0.5,
};
const UNIT: Record<string, number> = {
  kg: 1, kgs: 1, kilo: 1, kilos: 1, kilogramme: 1, kilogrammes: 1, كيلو: 1, كيلوات: 1, كلغ: 1, كغ: 1, كيلوغرام: 1,
  t: 1000, tonne: 1000, tonnes: 1000, ton: 1000, tone: 1000, طن: 1000, اطنان: 1000, طنان: 1000, طونات: 1000,
  quintal: 100, quintaux: 100, قنطار: 100,
};

/** Number words we do not parse: a unit after one of these has an amount we must not guess. */
const UNPARSED_NUMBER = /^(?:[وو]?(?:حداش|طناش|تلطاش|ربعطاش|خمسطاش|سطاش|سبعطاش|تمنطاش|تسعطاش|عشرين|تلاتين|ثلاثين|ربعين|اربعين|خمسين|ستين|سبعين|تمانين|تسعين|ميه|مية|ميات|الف|الاف|بزاف|شحال|كام)|onze|douze|treize|quatorze|quinze|seize|vingt|trente|quarante|cinquante|soixante|cent|cents|mille|plusieurs|quelques|combien|hdach|tnach|3ichrin|alf|myat|bzaf|ch7al|chhal)$/;

/**
 * Weights heard. A bare "طن"/"tonne" with no number reads as one unit but only as a low-confidence suggestion;
 * `unknownAmount` when the amount is a number word we do not parse.
 */
function findWeights(text: string, tokens: string[]): { values: number[]; low: Set<number>; unknownAmount: boolean } {
  const out: number[] = [];
  const low = new Set<number>();
  let unknownAmount = false;
  // Digits glued to a unit: "500kg", "2t", "1,5tonne"
  for (const m of text.matchAll(/(?:^|\s)(\d+(?:[.,]\d+)?)\s?(kgs?|kilos?|t|tonnes?|كيلو|كلغ|كغ|طن)(?=\s|$)/g)) {
    out.push(Math.round(Number(m[1]!.replace(',', '.')) * (UNIT[m[2]!] ?? 1)));
  }
  for (let i = 0; i < tokens.length; i++) {
    const unit = UNIT[tokens[i]!];
    if (!unit) continue;
    const prev = tokens[i - 1] ?? '';
    if (/^\d+(?:[.,]\d+)?$/.test(prev)) {
      const v = Math.round(Number(prev.replace(',', '.')) * unit);
      if (!out.includes(v)) out.push(v);
      continue;
    }
    const n = NUMBER_WORDS[prev];
    const next = tokens[i + 1];
    const next2 = tokens[i + 2];
    const half = next === 'ونص' || (next === 'w' && next2 === 'nos') || next === 'onos' || (next === 'et' && next2 === 'demi');
    if (n === undefined) {
      // "طن ونص" on its own is a common way to say 1.5 t; any other bare unit has no amount we can trust.
      if (unit === 1 || UNPARSED_NUMBER.test(prev)) unknownAmount = true;
      else {
        const v = half ? unit + unit / 2 : unit;
        out.push(v);
        if (!half) low.add(v);
      }
      continue;
    }
    let v = n * unit;
    // "طن ونص" / "tonne w nos" = 1.5 t
    if (half && unit >= 100) v += unit / 2;
    out.push(Math.round(v));
  }
  return { values: [...new Set(out)].filter((v) => v > 0), low, unknownAmount };
}

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

export function extractFromText(input: string, today: string): Extraction {
  const text = normalizeText(input);
  const tokens = text.split(' ').filter(Boolean);
  const unclear: Unclear[] = [];

  // Intent
  const isTrip = TRIP_WORDS.some((w) => hasPhrase(text, w));
  const isRequest = REQUEST_WORDS.some((w) => hasPhrase(text, w));
  let intent: Field<VoiceIntent> | null = null;
  if (isTrip && !isRequest) intent = { value: 'trip', confidence: 'high' };
  else if (isRequest && !isTrip) intent = { value: 'request', confidence: 'high' };
  else unclear.push('intent_unclear');

  // Cities and direction
  const hits = findCities(tokens);
  let pickupCity: Field<string> | null = null;
  let dropoffCity: Field<string> | null = null;
  const from = hits.filter((h) => h.direction === 'from');
  const to = hits.filter((h) => h.direction === 'to');
  if (!hits.length) unclear.push('no_city_found');
  else if (hits.length > 2 && (from.length !== 1 || to.length !== 1)) unclear.push('too_many_cities');
  else {
    if (from.length === 1) pickupCity = { value: from[0]!.slug, confidence: 'high' };
    if (to.length === 1) dropoffCity = { value: to[0]!.slug, confidence: 'high' };
    const unmarked = hits.filter((h) => !h.direction);
    if (hits.length === 2 && unmarked.length === 1) {
      // One direction is explicit, the other city is the other end ("كازا لمراكش").
      if (dropoffCity && !pickupCity) pickupCity = { value: unmarked[0]!.slug, confidence: 'high' };
      else if (pickupCity && !dropoffCity) dropoffCity = { value: unmarked[0]!.slug, confidence: 'high' };
    } else if (hits.length === 2 && unmarked.length === 2) {
      // Order alone is not enough to be sure: suggest, do not fill.
      pickupCity = { value: hits[0]!.slug, confidence: 'low' };
      dropoffCity = { value: hits[1]!.slug, confidence: 'low' };
      unclear.push('cities_without_direction');
    } else if (hits.length === 1 && unmarked.length === 1) {
      unclear.push('cities_without_direction');
    }
    if (pickupCity && dropoffCity && pickupCity.value === dropoffCity.value) {
      pickupCity = dropoffCity = null;
      unclear.push('cities_without_direction');
    }
  }

  // Date
  const dates = findDates(text, tokens, today);
  let date: Field<string> | null = null;
  if (dates.values.length === 1) date = dates.values[0]!;
  else if (dates.values.length > 1) unclear.push('several_dates');
  if (dates.unclear) unclear.push('date_unclear');

  // Weight
  const weights = findWeights(text, tokens);
  let weightKg: Field<number> | null = null;
  if (weights.values.length + (weights.unknownAmount ? 1 : 0) > 1) unclear.push('several_weights');
  else if (weights.values.length === 1) weightKg = { value: weights.values[0]!, confidence: weights.low.has(weights.values[0]!) ? 'low' : 'high' };
  else if (weights.unknownAmount) unclear.push('weight_unclear');

  // Vehicle
  let vehicleCategory: Field<string> | null = null;
  for (const [category, words] of VEHICLE_ALIASES) {
    if (words.some((w) => hasPhrase(text, w))) {
      vehicleCategory = { value: category, confidence: 'high' };
      break;
    }
  }

  // Cargo
  const noSeafood = SEAFOOD_PHRASES.reduce((s, p) => s.replaceAll(normalizeText(p), ' '), text);
  const cargoCategories = CARGO_ALIASES.filter(([c, words]) => words.some((w) => hasPhrase(c === 'FRESH_PRODUCE' ? noSeafood : text, w))).map(([c]) => c);
  if (FRIDGE_WORDS.some((w) => hasPhrase(text, w)) && vehicleCategory?.value !== 'REFRIGERATED_TRUCK') unclear.push('fridge_or_refrigerated');

  return {
    intent,
    pickupCity,
    dropoffCity,
    cities: hits.map((h) => h.slug),
    date,
    weightKg,
    vehicleCategory,
    cargoCategories,
    isReturn: RETURN_WORDS.some((w) => hasPhrase(text, w)),
    vehicleEmpty: EMPTY_WORDS.some((w) => hasPhrase(text, w)),
    unclear,
  };
}

// ---------------------------------------------------------------------------
// WhatsApp click-to-chat (official wa.me links; the user sends the message themselves)
// ---------------------------------------------------------------------------

/** `phoneE164` like +212612345678, or null for "choose a contact". */
export function whatsappLink(phoneE164: string | null, text: string): string {
  const digits = phoneE164 ? phoneE164.replace(/\D/g, '') : '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

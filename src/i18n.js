// Two languages, Japanese and English. Each piece of text is written in both at the place it is
// used — L('今日の残り', 'Left today') — so a change to the wording changes both together.

let lang = 'ja';

/** 'auto' follows the device: Japanese on a Japanese iPhone, English otherwise. */
export function resolveLang(pref) {
  if (pref === 'ja' || pref === 'en') return pref;
  const device = (globalThis.navigator?.languages?.[0] ?? globalThis.navigator?.language ?? 'ja').toLowerCase();
  return device.startsWith('ja') ? 'ja' : 'en';
}

export function setLang(l) {
  lang = l === 'en' ? 'en' : 'ja';
  if (globalThis.document) document.documentElement.lang = lang;
}

export const getLang = () => lang;
export const isEn = () => lang === 'en';

/** The Japanese or the English text, by the current language. */
export const L = (ja, en) => (lang === 'en' ? en : ja);

/** "3 records" / "1 record" in English; "3 件" in Japanese. */
export const count = (n, ja, one, many = `${one}s`) => {
  const s = n.toLocaleString('en-US');
  return lang === 'en' ? `${s} ${n === 1 ? one : many}` : `${n.toLocaleString('ja-JP')} ${ja}`;
};

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WD_JA = '日月火水木金土';
const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "2026年12月" / "December 2026" for a 'YYYY-MM' month. */
export function monthLabel(m) {
  const [y, mm] = m.split('-').map(Number);
  return lang === 'en' ? `${MONTH[mm - 1]} ${y}` : `${y}年${mm}月`;
}

/** "12月" / "Dec" for a 'YYYY-MM' month. */
export function monthShort(m) {
  const mm = Number(m.slice(5, 7));
  return lang === 'en' ? MON[mm - 1] : `${mm}月`;
}

/** "12月3日" / "Dec 3", with the year when it is not this year. */
export function dayLabel(iso, thisYear) {
  const [y, m, d] = iso.split('-').map(Number);
  const sameYear = String(y) === String(thisYear);
  return lang === 'en' ? `${MON[m - 1]} ${d}${sameYear ? '' : `, ${y}`}` : `${sameYear ? '' : `${y}年`}${m}月${d}日`;
}

/** "12月3日（水）" / "Wed, Dec 3". */
export function dayWithWeekday(iso) {
  const dt = new Date(iso + 'T00:00:00');
  return lang === 'en'
    ? `${WD_EN[dt.getDay()]}, ${MON[dt.getMonth()]} ${dt.getDate()}`
    : `${dt.getMonth() + 1}月${dt.getDate()}日（${WD_JA[dt.getDay()]}）`;
}

/** Day headers in the record list: "13日（土）" / "Sat, 13" this month, with the month otherwise. */
export function listDay(iso, today) {
  const dt = new Date(iso + 'T00:00:00');
  const sameMonth = iso.slice(0, 7) === today.slice(0, 7);
  const sameYear = iso.slice(0, 4) === today.slice(0, 4);
  if (lang === 'en') {
    return sameMonth ? `${WD_EN[dt.getDay()]}, ${dt.getDate()}` : `${WD_EN[dt.getDay()]}, ${MON[dt.getMonth()]} ${dt.getDate()}${sameYear ? '' : ` ’${iso.slice(2, 4)}`}`;
  }
  return `${sameYear ? '' : `${dt.getFullYear()}年`}${sameMonth ? '' : `${dt.getMonth() + 1}月`}${dt.getDate()}日（${WD_JA[dt.getDay()]}）`;
}

/** Built-in category names in English, used while the person has not renamed them. */
const CATEGORY_EN = {
  food: { 食費: 'Food' }, daily: { 日用品: 'Household' }, transport: { 交通: 'Transit' }, social: { 交際: 'Social' },
  hobby: { 趣味: 'Hobbies' }, clothing: { '服・美容': 'Clothes', 服: 'Clothes' }, health: { 医療: 'Health' },
  books: { 学び: 'Learning', 本: 'Books' }, travel: { 旅行: 'Travel' }, other: { その他: 'Other' },
  utilities: { '水道・光熱': 'Utilities' }, housing: { 住まい: 'Housing' }, insurance: { 保険: 'Insurance' },
  phone: { 通信: 'Phone' }, subscriptions: { サブスク: 'Subscriptions' }, loan: { ローン: 'Loans' },
  cafe: { カフェ: 'Café' }, drinks: { 飲み会: 'Drinks' }, beauty: { 美容: 'Beauty' }, design: { デザイン: 'Design' },
  car: { 車: 'Car' }, uncategorized: { 未分類: 'Uncategorized' },
};

/** A category's name as shown: its English name for a built-in one in English, else what the person typed. */
export function categoryName(c) {
  if (!c) return '';
  return (lang === 'en' && CATEGORY_EN[c.id]?.[c.name]) || c.name;
}

// Money Atlas — data model.
// Plain ES module, no dependencies: runs in the browser and in Node.

export const SCHEMA_VERSION = 1;

/** Why the money was spent. `null` = not tagged yet. */
export const TAGS = /** @type {const} */ (['need', 'grow', 'waste']);

/** How a category's monthly budget behaves at month end. */
export const CARRYOVER = /** @type {const} */ ([
  'reset',   // leftover and overspend both vanish
  'surplus', // leftover rolls into next month, overspend vanishes
  'both',    // leftover and overspend both roll over (a sinking fund)
]);

/**
 * @typedef {'need'|'grow'|'waste'} Tag
 *
 * @typedef {Object} TagChange
 * @property {Tag|null} tag
 * @property {string} at            ISO timestamp
 * @property {'import'|'user'} by
 *
 * @typedef {Object} Entry          One expense.
 * @property {string} id
 * @property {string} date          'YYYY-MM-DD'
 * @property {number} amount        Yen, integer, >= 0
 * @property {string} categoryId
 * @property {string} memo          Free text ('' when empty)
 * @property {Tag|null} tag
 * @property {TagChange[]} tagHistory  Every tag the entry has had; never rewritten
 * @property {'card'|null} payment
 * @property {string|null} recurringId Set when posted by a recurring item
 * @property {string[]} flags       Import warnings to review ('year-inferred', …)
 * @property {Object|null} source   Original row when imported
 * @property {string} createdAt
 * @property {string} updatedAt
 *
 * @typedef {Object} Category
 * @property {string} id
 * @property {string} name          Display name
 * @property {'variable'|'sinking'|'fixed'} kind  'sinking' = its switch 「余った分を積み立てる」 is on (a fund, outside
 *                                  the daily allowance); 'fixed' = paid by recurring items; never in the daily allowance
 * @property {string} [fundFrom]    'YYYY-MM' the fund counts from: the month its switch was turned on
 * @property {{name:string, amount:number}|null} [goal]  What the fund is for (optional)
 * @property {'reset'|'surplus'|'both'} carryover
 * @property {Tag} defaultTag       Pre-selected when recording
 * @property {string} icon           Key of a line icon in src/icons.js
 * @property {number} order          Position in lists
 * @property {boolean} archived
 *
 * @typedef {Object} Recurring      A subscription or fixed cost, posted automatically.
 * @property {string} id
 * @property {string} name
 * @property {number} amount
 * @property {'monthly'|'yearly'} cycle
 * @property {string} nextDate      'YYYY-MM-DD'
 * @property {number} anchorDay     Day of month it is due (kept across short months)
 * @property {string} categoryId
 * @property {Tag} tag
 * @property {'fixed'|'subscription'|'savings'} kind  'savings' = 先取り貯蓄, never counted as spending
 * @property {number|null} remindDaysBefore  null = no renewal reminder
 * @property {boolean} active
 *
 * @typedef {Object} Budget
 * @property {Object<string, number>} standard            categoryId -> yen per month
 * @property {Object<string, Object<string, number>>} overrides  'YYYY-MM' -> categoryId -> yen
 * @property {number} [simple]                 one overall monthly amount for everyday spending
 * @property {'total'|'category'} [by]         which of the two sets everyday spending (missing in older data)
 * @property {{on:boolean, from?:string}} [carry] everyday leftovers roll into the next month, counted from 'YYYY-MM'
 */

/** Emoji icons used by version 0.3.x; kept so they can be converted to line icons. */
export const DEFAULT_ICONS = {
  food: '🍙', cafe: '☕️', drinks: '🍺', hobby: '🎮', daily: '🧴', transport: '🚃', beauty: '💇', books: '📚',
  design: '✏️', other: '📦', clothing: '👕', travel: '✈️', car: '🚗',
  housing: '🏠', insurance: '🛡️', phone: '📱', subscriptions: '🔁', loan: '🏦',
};
export const FALLBACK_ICON = 'tag';

/**
 * What a new install starts with: everyday spending most people share. Names are four characters
 * at most, so they fit the record sheet's buttons. Ids are shared with the ExpenseBook mapping where
 * the meaning is the same, so an import fills these instead of adding twins. 水道・光熱 is for bills:
 * like the fixed categories below, it is used by recurring payments, not on the record sheet.
 */
export const STARTER_CATEGORIES = [
  { id: 'food',      name: '食費',       kind: 'variable', carryover: 'reset',   defaultTag: 'need' },
  { id: 'daily',     name: '日用品',     kind: 'variable', carryover: 'reset',   defaultTag: 'need' },
  { id: 'transport', name: '交通',       kind: 'variable', carryover: 'reset',   defaultTag: 'need' },
  { id: 'social',    name: '交際',       kind: 'variable', carryover: 'surplus', defaultTag: 'need' },
  { id: 'hobby',     name: '趣味',       kind: 'variable', carryover: 'surplus', defaultTag: 'need' },
  { id: 'clothing',  name: '服・美容',   kind: 'variable', carryover: 'surplus', defaultTag: 'need' },
  { id: 'health',    name: '医療',       kind: 'variable', carryover: 'reset',   defaultTag: 'need' },
  { id: 'books',     name: '学び',       kind: 'variable', carryover: 'surplus', defaultTag: 'grow' },
  { id: 'travel',    name: '旅行',       kind: 'sinking',  carryover: 'both',    defaultTag: 'need' },
  { id: 'other',     name: 'その他',     kind: 'variable', carryover: 'reset',   defaultTag: 'need' },
  { id: 'utilities', name: '水道・光熱', kind: 'fixed',    carryover: 'reset',   defaultTag: 'need' },
];

/** Categories for recurring payments. They are outside the daily allowance. */
export const FIXED_CATEGORIES = [
  { id: 'housing',       name: '住まい', kind: 'fixed', carryover: 'reset', defaultTag: 'need', archived: false },
  { id: 'insurance',     name: '保険',   kind: 'fixed', carryover: 'reset', defaultTag: 'need', archived: false },
  { id: 'phone',         name: '通信',   kind: 'fixed', carryover: 'reset', defaultTag: 'need', archived: false },
  { id: 'subscriptions', name: 'サブスク', kind: 'fixed', carryover: 'reset', defaultTag: 'need', archived: false },
  { id: 'loan',          name: 'ローン', kind: 'fixed', carryover: 'reset', defaultTag: 'need', archived: false },
];

/** Where built-in categories sit in lists (categories made later go at the end). */
export const BUILTIN_ORDER = [
  'food', 'daily', 'transport', 'social', 'hobby', 'clothing', 'health', 'books', 'travel', 'other',
  'cafe', 'drinks', 'beauty', 'design', 'car',
  'housing', 'utilities', 'insurance', 'phone', 'subscriptions', 'loan',
];

/**
 * Categories of the old ExpenseBook app, mapped to Money Atlas.
 * Key = the old app's category text (trimmed). Several keys may share an id (merges).
 * @type {Object<string, Omit<Category, 'archived'>>}
 */
export const EXPENSEBOOK_CATEGORIES = {
  'foods':            { id: 'food',      name: '食費',     kind: 'variable', carryover: 'reset',   defaultTag: 'need' },
  'カフェ':            { id: 'cafe',      name: 'カフェ',   kind: 'variable', carryover: 'reset',   defaultTag: 'need' },
  'drinking session': { id: 'drinks',    name: '飲み会',   kind: 'variable', carryover: 'surplus', defaultTag: 'need' },
  'hobby/amusement':  { id: 'hobby',     name: '趣味',     kind: 'variable', carryover: 'surplus', defaultTag: 'need' },
  'commodities':      { id: 'daily',     name: '日用品',   kind: 'variable', carryover: 'reset',   defaultTag: 'need' },
  'traffic':          { id: 'transport', name: '交通',     kind: 'variable', carryover: 'reset',   defaultTag: 'need' },
  'beauty':           { id: 'beauty',    name: '美容',     kind: 'variable', carryover: 'surplus', defaultTag: 'need' },
  'book':             { id: 'books',     name: '本',       kind: 'variable', carryover: 'surplus', defaultTag: 'grow' },
  'design':           { id: 'design',    name: 'デザイン', kind: 'variable', carryover: 'surplus', defaultTag: 'grow' },
  'other':            { id: 'other',     name: 'その他',   kind: 'variable', carryover: 'reset',   defaultTag: 'need' },
  'clothing':         { id: 'clothing',  name: '服',       kind: 'sinking',  carryover: 'both',    defaultTag: 'need' },
  'clothes':          { id: 'clothing',  name: '服',       kind: 'sinking',  carryover: 'both',    defaultTag: 'need' },
  'Travel':           { id: 'travel',    name: '旅行',     kind: 'sinking',  carryover: 'both',    defaultTag: 'need' },
  'car goods':        { id: 'car',       name: '車',       kind: 'sinking',  carryover: 'both',    defaultTag: 'need' },
};

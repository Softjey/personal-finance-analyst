/** Five invented households with facts planted for the questions to find. */
import { builder, MONTHS, type Household } from "./household.ts";
import { messy } from "./messy.ts";

const from = (month: string) => MONTHS.slice(MONTHS.indexOf(month));


/** Every month before this one. */
export const before = (month: string) => MONTHS.slice(0, MONTHS.indexOf(month));

/** Kyiv, salaried. Planted: raise in March 2026, forgotten app subscription, August holiday, a refund, a friend's debt, USD savings. */
const olena = (): Household => {
  const b = builder("olena", "UAH");
  b.account({ key: "mono", name: "Monobank", currency: "UAH", number: "**** 4411", opening: 40_000 });
  b.account({ key: "usd", name: "USD savings", currency: "USD", opening: 1200 });
  b.account({ key: "cash", name: "Готівка", currency: "UAH", type: "cash", opening: 2000 });
  b.account({ key: "debt", name: "Борг Андрія", currency: "UAH", type: "debt" });
  b.monthly({ account: "mono", day: 5, amount: (m) => (m >= "2026-03" ? 62_000 : 52_000), merchant: "ТОВ Світанок", category: "Income", description: "Зарплата" });
  b.monthly({ account: "mono", day: 2, amount: -16_000, merchant: "Оренда квартири", category: "Housing" });
  b.monthly({ account: "mono", day: 12, amount: () => -b.random.money(1400, 2600), merchant: "Київенерго", category: "Utilities" });
  b.habit({ account: "mono", times: [9, 12], spend: [220, 900], merchants: ["Сільпо", "АТБ", "Novus"], category: "Groceries" });
  b.habit({ account: "mono", times: [3, 6], spend: [350, 1100], merchants: ["Пузата Хата", "Ресторан Канапа", "Сушия"], category: "Dining" });
  b.habit({ account: "mono", times: [6, 10], spend: [65, 190], merchants: ["Aroma Kava", "Львівські круасани"], category: "Coffee & Bakery" });
  b.habit({ account: "mono", times: [4, 8], spend: [90, 320], merchants: ["Uklon", "Київ Метро"], category: "Transport" });
  b.monthly({ account: "mono", day: 8, amount: -250, merchant: "Київстар", category: "Phone & Internet" });
  b.monthly({ account: "mono", day: 14, amount: -199, merchant: "Netflix", category: "Subscriptions & Apps" });
  b.monthly({ account: "mono", day: 21, amount: -169, merchant: "Spotify", category: "Subscriptions & Apps" });
  b.monthly({ account: "mono", day: 17, amount: -349, merchant: "LingoFox Premium", category: "Subscriptions & Apps", months: from("2026-01") });
  b.add({ account: "mono", month: "2026-07", day: 3, amount: -18_400, merchant: "SkyUp Airlines", category: "Travel", tags: ["holiday"] });
  b.add({ account: "mono", month: "2026-08", day: 10, amount: -27_500, merchant: "Sunset Hotel Antalya", category: "Travel", tags: ["holiday"] });
  b.add({ account: "mono", month: "2026-08", day: 14, amount: -3_900, merchant: "Antalya Bazaar", category: "Shopping", tags: ["holiday"] });
  const shoes = b.add({ account: "mono", month: "2026-10", day: 6, amount: -4_200, merchant: "Intertop", category: "Clothing & Shoes" });
  b.refund(shoes, "2026-10", 19);
  b.habit({ account: "mono", months: MONTHS.filter((_, i) => i % 2 === 0), times: [1, 1], spend: [1200, 3800], merchants: ["Reserved", "Zara"], category: "Clothing & Shoes" });
  b.monthly({ account: "mono", day: 25, amount: -1500, merchant: "Повернись живим", category: "Donations" });
  for (const month of MONTHS) b.transfer("mono", "cash", month, 6, 3000);
  b.habit({ account: "cash", times: [3, 5], spend: [200, 700], merchants: ["Ринок"], category: "Groceries" });
  b.add({ account: "debt", month: "2026-05", day: 9, amount: 9000, merchant: "Андрій", category: "Internal Transfer", internal: true, description: "Позичила Андрію" });
  b.add({ account: "debt", month: "2026-09", day: 4, amount: -4000, merchant: "Андрій", category: "Internal Transfer", internal: true, description: "Андрій повернув частину" });
  b.add({ account: "mono", month: "2026-05", day: 9, amount: -9000, merchant: "Андрій", category: "Internal Transfer", internal: true });
  b.add({ account: "mono", month: "2026-09", day: 4, amount: 4000, merchant: "Андрій", category: "Internal Transfer", internal: true });
  return b.house;
};

/** Warsaw couple. Planted: May 2026 statement missing for one account, deposit, irregular large costs, rules. */
const kowalski = (): Household => {
  const b = builder("kowalski", "PLN");
  b.account({ key: "mbank", name: "mBank wspólne", currency: "PLN", number: "**** 2201", opening: 9000 });
  b.account({ key: "pko", name: "PKO Kasia", currency: "PLN", number: "**** 7740", opening: 6000 });
  b.account({ key: "save", name: "Oszczędności", currency: "PLN", number: "**** 2299", opening: 20_000 });
  b.account({ key: "kaucja", name: "Kaucja za mieszkanie", currency: "PLN", type: "deposit", opening: 6400 });
  b.monthly({ account: "mbank", day: 28, amount: 11_200, merchant: "Orbita Software", category: "Income", description: "Wynagrodzenie" });
  const withoutMay = MONTHS.filter((month) => month !== "2026-05");
  b.monthly({ account: "pko", day: 10, amount: 7300, merchant: "Szkoła Językowa Lingua", category: "Income", description: "Wynagrodzenie", months: withoutMay });
  b.monthly({ account: "mbank", day: 3, amount: -3900, merchant: "Czynsz wynajem", category: "Housing" });
  b.monthly({ account: "mbank", day: 15, amount: () => -b.random.money(260, 420), merchant: "Tauron", category: "Utilities" });
  b.habit({ account: "mbank", times: [8, 11], spend: [45, 260], merchants: ["Biedronka", "Lidl", "Auchan"], category: "Groceries" });
  b.habit({ account: "pko", months: withoutMay, times: [4, 6], spend: [30, 140], merchants: ["Żabka", "Carrefour"], category: "Groceries" });
  b.habit({ account: "pko", months: withoutMay, times: [3, 5], spend: [60, 240], merchants: ["Pizza Hut", "Sushi Kado", "Bistro Zielone"], category: "Dining" });
  b.habit({ account: "mbank", times: [2, 4], spend: [180, 320], merchants: ["Orlen"], category: "Transport" });
  b.monthly({ account: "mbank", day: 9, amount: -130, merchant: "Orange", category: "Phone & Internet" });
  b.monthly({ account: "mbank", day: 18, amount: -67, merchant: "Netflix", category: "Subscriptions & Apps" });
  b.monthly({ account: "pko", day: 22, amount: -119, merchant: "Fitness Forma", category: "Sports & Fitness", months: withoutMay });
  b.add({ account: "mbank", month: "2026-02", day: 16, amount: -4380, merchant: "AutoSerwis Nowak", category: "Transport", tags: ["large"] });
  b.add({ account: "mbank", month: "2026-04", day: 7, amount: -2150, merchant: "PZU", category: "Insurance", tags: ["large"] });
  b.add({ account: "mbank", month: "2026-09", day: 11, amount: -5600, merchant: "Media Expert", category: "Electronics", tags: ["large"] });
  b.add({ account: "mbank", month: "2026-11", day: 20, amount: -3100, merchant: "Klinika Dentystyczna Uśmiech", category: "Healthcare", tags: ["large"] });
  b.habit({ account: "mbank", times: [1, 2], spend: [90, 260], merchants: ["Kocia Karma Sklep", "Weterynarz Łapa"], category: "Home & Household", tags: ["cat"] });
  b.house.rules.push({ pattern: "Kocia Karma", category: "Home & Household" }, { pattern: "Weterynarz", category: "Home & Household" });
  for (const month of MONTHS) b.transfer("mbank", "save", month, 29, 1500);
  b.house.planned.push({ account: "mbank", date: "2027-01-15", amount: -2150, description: "PZU ubezpieczenie", category: "Insurance" });
  return b.house;
};

/** UK freelancer. Planted: company taxes, business-to-personal moves that look like income, EUR clients, irregular income. */
const miller = (): Household => {
  const b = builder("miller", "GBP");
  b.account({ key: "biz", name: "Miller Design Ltd", currency: "GBP", kind: "Business", number: "**** 8812", opening: 12_000 });
  b.account({ key: "eur", name: "Wise EUR", currency: "EUR", kind: "Business", number: "**** 3090", opening: 800 });
  b.account({ key: "own", name: "Personal current", currency: "GBP", number: "**** 1045", opening: 3000 });
  const incomes: Record<string, number> = {};
  for (const month of MONTHS) {
    incomes[month] = month === "2026-06" ? 1400 : b.random.money(3800, 6800);
    b.add({ account: "biz", month, day: 7, amount: incomes[month], merchant: "Fernhill Studios", category: "Income", description: "Invoice payment" });
    if (b.random.chance(0.6)) b.add({ account: "eur", month, day: 11, amount: b.random.money(900, 2400), merchant: "Brücke GmbH", category: "Income", description: "Invoice payment" });
  }
  for (const month of ["2025-10", "2026-01", "2026-04", "2026-07", "2026-10"]) {
    b.add({ account: "biz", month, day: 24, amount: -b.random.money(2100, 3200), merchant: "HMRC VAT", category: "Income Tax & VAT" });
  }
  b.add({ account: "biz", month: "2026-07", day: 30, amount: -4870, merchant: "HMRC Corporation Tax", category: "Income Tax & VAT" });
  b.monthly({ account: "biz", day: 26, amount: -145, merchant: "Ledger & Co Accountants", category: "Accounting" });
  b.monthly({ account: "biz", day: 4, amount: -54, merchant: "Adobe", category: "Business Services" });
  b.monthly({ account: "biz", day: 13, amount: -16, merchant: "GitHub", category: "Cloud & Dev" });
  b.monthly({ account: "biz", day: 19, amount: -20, merchant: "Claude Pro", category: "AI Tools", months: from("2026-02") });
  b.add({ account: "biz", month: "2026-03", day: 12, amount: -1899, merchant: "Apple Store", category: "Electronics", tags: ["large"] });
  for (const month of MONTHS) b.transfer("biz", "own", month, 28, 2800);
  b.monthly({ account: "own", day: 1, amount: -1250, merchant: "Parkside Lettings", category: "Housing", description: "Rent" });
  b.monthly({ account: "own", day: 6, amount: () => -b.random.money(90, 170), merchant: "Octopus Energy", category: "Utilities" });
  b.habit({ account: "own", times: [6, 9], spend: [14, 82], merchants: ["Tesco", "Sainsbury's", "Aldi"], category: "Groceries" });
  b.habit({ account: "own", times: [2, 5], spend: [18, 64], merchants: ["Nando's", "Dishoom"], category: "Dining" });
  b.habit({ account: "own", times: [3, 7], spend: [3, 9], merchants: ["Pret A Manger", "Costa"], category: "Coffee & Bakery" });
  b.monthly({ account: "own", day: 9, amount: -38, merchant: "PureGym", category: "Sports & Fitness" });
  b.monthly({ account: "own", day: 15, amount: -11.99, merchant: "Spotify", category: "Subscriptions & Apps" });
  return b.house;
};

/** Family in Valencia. Planted: rent and Netflix price rises, a transfer to own savings that is not imported, a returned sofa. */
const novak = (): Household => {
  const b = builder("novak", "EUR");
  b.account({ key: "bbva", name: "BBVA family", currency: "EUR", number: "**** 5521", opening: 4000 });
  b.account({ key: "card", name: "Visa card", currency: "EUR", number: "**** 9034" });
  b.monthly({ account: "bbva", day: 27, amount: 2650, merchant: "Levante Logistica SL", category: "Income", description: "Nomina" });
  b.monthly({ account: "bbva", day: 30, amount: 1900, merchant: "Colegio Mirasol", category: "Income", description: "Nomina" });
  b.monthly({ account: "bbva", day: 2, amount: (m) => (m >= "2026-06" ? -1180 : -1050), merchant: "Alquiler piso", category: "Housing" });
  b.monthly({ account: "bbva", day: 10, amount: () => -b.random.money(70, 160), merchant: "Iberdrola", category: "Utilities" });
  b.monthly({ account: "bbva", day: 16, amount: (m) => (m >= "2026-04" ? -17.99 : -13.99), merchant: "Netflix", category: "Subscriptions & Apps" });
  b.habit({ account: "card", times: [9, 12], spend: [22, 110], merchants: ["Mercadona", "Consum", "Lidl"], category: "Groceries" });
  b.habit({ account: "card", times: [3, 6], spend: [24, 90], merchants: ["La Taberna", "Pizzeria Roma"], category: "Dining" });
  b.habit({ account: "card", times: [2, 3], spend: [45, 80], merchants: ["Repsol"], category: "Transport" });
  b.habit({ account: "bbva", times: [1, 2], spend: [20, 75], merchants: ["Farmacia Sol"], category: "Healthcare" });
  b.monthly({ account: "bbva", day: 20, amount: -45, merchant: "Movistar", category: "Phone & Internet" });
  b.habit({ account: "card", times: [1, 3], spend: [15, 120], merchants: ["Zara", "Decathlon"], category: "Clothing & Shoes" });
  const sofa = b.add({ account: "card", month: "2026-09", day: 18, amount: -899, merchant: "IKEA", category: "Home & Household" });
  b.refund(sofa, "2026-09", 29);
  b.add({ account: "card", month: "2026-10", day: 8, amount: -640, merchant: "IKEA", category: "Home & Household", tags: ["large"] });
  // Looks like spending; in truth it is the family's own savings, which was never imported.
  b.monthly({ account: "bbva", day: 28, amount: -600, merchant: "Traspaso a ahorro propio ES** 7788", category: "Other Expense", tags: ["hidden-saving"] });
  for (const month of MONTHS) b.transfer("bbva", "card", month, 1, 1200);
  return b.house;
};

/** A Ukrainian sole trader paid in EUR. Planted: taxes by quarter, debts both ways, a large irregular purchase. */
const petro = (): Household => {
  const b = builder("petro", "UAH");
  b.account({ key: "fop", name: "ФОП ПриватБанк", currency: "UAH", kind: "Business", number: "**** 0070", opening: 30_000 });
  b.account({ key: "eur", name: "ФОП EUR", currency: "EUR", kind: "Business", number: "**** 0071", opening: 500 });
  b.account({ key: "card", name: "Особиста картка", currency: "UAH", number: "**** 6633", opening: 15_000 });
  b.account({ key: "owe", name: "Я винен Ігорю", currency: "UAH", type: "debt" });
  for (const month of MONTHS) {
    b.add({ account: "eur", month, day: 3, amount: month >= "2026-09" ? 2900 : 3400, merchant: "Nordwind GmbH", category: "Income", description: "Оплата за послуги" });
    b.transfer("eur", "fop", month, 8, 2500, 2500 * 48);
    b.transfer("fop", "card", month, 9, 85_000);
    b.add({ account: "fop", month, day: 19, amount: -1902, merchant: "ГУ ДПС ЄСВ", category: "Social Security" });
  }
  for (const month of ["2025-10", "2026-01", "2026-04", "2026-07", "2026-10"]) {
    b.add({ account: "fop", month, day: 15, amount: -b.random.money(17_000, 23_000), merchant: "ГУК єдиний податок", category: "Income Tax & VAT" });
  }
  b.monthly({ account: "card", day: 1, amount: -19_000, merchant: "Орендодавець Львів", category: "Housing" });
  b.habit({ account: "card", times: [8, 12], spend: [250, 1200], merchants: ["Сільпо", "АТБ", "Рукавичка"], category: "Groceries" });
  b.habit({ account: "card", times: [5, 9], spend: [400, 1600], merchants: ["Glovo", "Bolt Food"], category: "Food Delivery" });
  b.habit({ account: "card", times: [2, 4], spend: [700, 1900], merchants: ["WOG", "OKKO"], category: "Transport" });
  b.monthly({ account: "card", day: 11, amount: -600, merchant: "Vodafone", category: "Phone & Internet" });
  b.monthly({ account: "card", day: 6, amount: -1100, merchant: "SportLife", category: "Sports & Fitness" });
  b.add({ account: "card", month: "2026-06", day: 21, amount: -54_999, merchant: "Comfy", category: "Electronics", tags: ["large"] });
  b.add({ account: "owe", month: "2026-06", day: 20, amount: -30_000, merchant: "Ігор", category: "Internal Transfer", internal: true });
  b.add({ account: "card", month: "2026-06", day: 20, amount: 30_000, merchant: "Ігор", category: "Internal Transfer", internal: true, description: "Позика від Ігоря" });
  b.add({ account: "owe", month: "2026-10", day: 5, amount: 10_000, merchant: "Ігор", category: "Internal Transfer", internal: true });
  b.add({ account: "card", month: "2026-10", day: 5, amount: -10_000, merchant: "Ігор", category: "Internal Transfer", internal: true });
  return b.house;
};

export const households: Record<string, Household> = Object.fromEntries(
  [olena(), kowalski(), miller(), novak(), petro(), ...Object.values(messy).map((m) => m.house)].map((house) => [house.id, house])
);



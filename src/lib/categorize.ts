/**
 * Built-in generic category rules: public merchant names and bank wording in English, Ukrainian and
 * Polish. Personal preferences belong in user rules, never here.
 */
import type { TransactionCategory } from "@/types/bank";

/**
 * Upper case, single spaces, no diacritics, so "Prąd" matches "PRAD". Applied to tokens and text
 * alike, which also keeps Cyrillic consistent ("й" folds to "и" on both sides).
 */
export const normalizeText = (value: string | null | undefined): string =>
  (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

/**
 * A token must start a word ("BP" does not match "BPID"); no trailing boundary, so stems match
 * inflected forms ("RESTAUR" matches "Restauracja"). A trailing "$" demands a whole word.
 */
const compile = (tokens: string[]): RegExp =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${tokens
      .map((token) => {
        const whole = token.endsWith("$");
        const text = normalizeText(whole ? token.slice(0, -1) : token).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return whole ? `${text}(?![\\p{L}\\p{N}])` : text;
      })
      .join("|")})`,
    "u"
  );

/** Money coming in that is clearly earned. */
const INCOME = compile([
  "SALARY", "PAYROLL", "DIVIDEND", "WYNAGRODZEN", "ЗАРПЛАТ", "ЗАРОБІТНА", "АВАНС$", "ДИВІДЕНД",
]);

/** Legal forms of the companies that pay salaries and invoices. */
const COMPANY = /(?<![\p{L}\p{N}])(?:SP\. ?Z ?O\.? ?O|S\.A\.|S\.R\.O|LTD|LLC|INC|GMBH|S\.?L\.?|ТОВ)(?![\p{L}\p{N}])/u;

/** Money that comes back is not earned. */
const RETURNED = compile(["ZWROT", "REFUND", "RETURN", "ПОВЕРНЕН", "STORNO", "CASHBACK", "КЕШБЕК"]);

/** Money going out, first match wins: the specific lists come before the broad ones. */
const RULES: [TransactionCategory, RegExp][] = (
  [
    ["Friends", ["TRANSFER TO A MOBILE PHONE", "TRANSFER TO THE PHON", "NA TELEFON", "ПЕРЕКАЗ ЗА НОМЕРОМ"]],
    ["Cash & ATM", [
      "CASH MACHINE", "GELDAUTOMAT", "CAJERO", "ВИДАЧА ГОТІВКИ",
      "ATM$", "CASH WITHDRAWAL", "BANKOMAT", "WYPLATA GOTOWKI", "БАНКОМАТ", "ЗНЯТТЯ ГОТІВКИ"]],
    ["Bank Fees", [
      "MONTHLY ACCOUNT FEE", "MONTHLY SERVICE FEE", "MAINTENANCE FEE", "KONTOFUEHRUNG", "KONTOFÜHRUNG", "COMISION", "OPLATA ZA PROWADZENIE",
      "COMMISSION", "BANK FEE", "CARD FEE", "SERVICE CHARGE", "OPLATA ZA TRANSAKCJE", "PROWIZJA", "PRZEWALUTOWANIE",
      "KOSZT PRZELEWU", "OPLATA ZA KARTE", "OPLATA MIESIECZNA", "КОМІСІЯ", "ПЛАТА ЗА ОБСЛУГОВУВАННЯ",
    ]],
    ["Donations", [
      "DONATION", "UNICEF", "RED CROSS", "CARITAS", "WOSP", "ПОВЕРНИСЬ ЖИВИМ", "SAVE LIFE", "UNITED24", "БЛАГОДІЙН",
    ]],
    ["Housing", [
      "MIETE$", "ALQUILER", "NAJEMNE",
      "RENT$", "CZYNSZ", "NAJMU", "ADMINISTRACYJNY", "MORTGAGE", "ОРЕНДА", "КВАРТПЛАТ", "ОСББ"]],
    ["Home & Household", [
      "ACTION$", "АВРОРА", "НОВА ЛІНІЯ", "BAUHAUS", "HORNBACH",
      "IKEA", "JYSK", "LEROY MERLIN", "LEROYMERLIN", "CASTORAMA", "OBI$", "AGATA MEBLE", "BRICOMARCHE", "DEALZ",
      "TEDI", "PEPCO", "ЕПІЦЕНТР", "EPICENTR", "HOME DEPOT",
    ]],
    ["Phone & Internet", [
      "VODAFONE", "KYIVSTAR", "КИЇВСТАР", "LIFECELL", "ORANGE", "T-MOBILE", "PLAY.PL", "PLUS.PL", "VECTRA", "UPC$",
      "RECHARGE", "DOLADOWANIA", "INTERNET$", "ПОПОВНЕННЯ МОБІЛЬНОГО",
    ]],
    ["Utilities", [
      "ELECTRICITY", "UTILITY", "PRAD$", "ENERGA", "ENEA$", "TAURON", "PGNIG", "WODOCIAG", "ОБЛЕНЕРГО", "ЕЛЕКТРОЕНЕРГ",
      "ГАЗ$", "ГАЗМЕРЕЖ", "ВОДОКАНАЛ", "КОМУНАЛЬН", "YASNO",
    ]],
    ["Healthcare", [
      "FARMACIA", "LEKARNA", "DR.MAX", "DR MAX", "ПОДОРОЖНИК", "АНЦ$", "CVS$", "WALGREENS", "GEMINI APTEKA", "DOZ.PL",
      "APTEKA", "PHARMACY", "DOCTOR", "DENTAL", "LUXMED", "MEDICOVER", "SUPER-PHARM", "MASAZ", "АПТЕКА", "КЛІНІКА",
      "СТОМАТОЛОГ",
    ]],
    ["Vending", ["VENDING", "AUTOMAT$", "AUTOMATY$", "ZAKUP W AUTOMACIE", "DELIKOMAT", "АВТОМАТ$", "АВТОМАТИ$"]],
    ["Groceries", [
      "DINO$", "POLOMARKET", "TOPAZ", "CHATA POLSKA", "SPOZYWCZ", "МЕГАМАРКЕТ", "ЕКОМАРКЕТ", "ЕКО МАРКЕТ", "ПРОДУКТИ", "КОЛО МАРКЕТ", "СІМ23", "ФУДМАРКЕТ", "SAINSBURY", "ASDA$", "MORRISONS", "WAITROSE", "CO-OP FOOD", "TRADER JOE", "WHOLE FOODS", "SAFEWAY", "KROGER", "COSTCO", "MERCADONA", "CONSUM$", "DIA$", "FOOD STORE", "PENNY$", "GLOBUS",
      "LIDL", "BIEDRONKA", "STOKROTKA", "AUCHAN", "CARREFOUR", "ZABKA", "ZAPPKA", "LEWIATAN", "ALDI", "SPAR$",
      "EUROSPAR", "LECLERC", "INTERMARCHE", "NETTO", "KAUFLAND", "TESCO", "BILLA", "REWE", "EDEKA", "WALMART",
      "DELIKATESY", "SKLEP SPOZ", "SUPERMARKET", "GROCER", "TGTG", "TOO GOOD TO GO", "АТБ$", "СІЛЬПО", "SILPO",
      "NOVUS", "НОВУС", "ФОРА", "METRO CASH", "VARUS", "ВАРУС", "АШАН",
    ]],
    ["Food Delivery", ["WOLT", "GLOVO", "UBER EATS", "UBEREATS", "BOLT FOOD", "PYSZNE", "DELIVEROO", "RAKETA"]],
    ["Coffee & Bakery", [
      "PRET A MANGER", "GREGGS", "DUNKIN",
      "STARBUCKS", "SBX$", "COSTA", "COFFEE", "CAFE", "CAFFE", "KAWIARNIA", "CUKIERNIA", "PIEKARNIA", "BAKERY",
      "CROISSANT", "LODZIARNI", "BUBBLE TEA", "AROMA KAVA", "LVIV CROISSANTS", "КАВ'ЯРНЯ", "КАВА$", "ПЕКАРНЯ",
    ]],
    ["Fast Food", [
      "NANDO", "CHIPOTLE", "WENDY'S", "TACO BELL", "ДОМІНО",
      "MCDONALD", "KFC", "BURGER KING", "SUBWAY", "PIZZA HUT", "DOMINO", "KEBAB", "KEBAP", "DONER", "PIZZ",
      "ZAPIEKAN", "МАКДОНАЛЬДЗ", "ПІЦЦА", "ПУЗАТА ХАТА",
    ]],
    ["Dining", [
      "RESTAUR", "SUSHI", "RAMEN", "TRATTORIA", "BISTRO", "PUB$", "BAR$", "GASTRO", "GRILL", "РЕСТОРАН", "СУШІ",
    ]],
    ["Sports & Fitness", ["MULTISPORT", "EMULTISPORT", "FITNESS", "GYM$", "BOULDERING", "SILOWNI", "BASEN$", "DECATHLON", "СПОРТЗАЛ", "SPORTLIFE"]],
    ["Entertainment", [
      "CINEMA", "KINO", "MULTIKINO", "HELIOS", "BOWLING", "KREGIELNIA", "MUZEUM", "MUSEUM", "THEATRE", "STEAM$",
      "STEAMGAMES", "PLAYSTATION", "NINTENDO", "TICKET", "КІНОТЕАТР", "MULTIPLEX",
    ]],
    ["Transport", [
      "UKLON", "УКЛОН", "TFL", "DEUTSCHE BAHN", "DB VERTRIEB", "BVG$", "RENFE", "REPSOL", "CEPSA", "BENZINA", "ARAL$", "UPG$", "KLO$", "АЗС", "MPK$", "ZTM$", "MOL$", "AMIC",
      "UBER", "BOLT", "FREENOW", "ORLEN", "SHELL", "LOTOS", "CIRCLE K", "PALIW", "PKP", "JAKDOJADE", "KOLEO",
      "SKM$", "NEXTBIKE", "FLIXBUS", "FLIX", "PARKING", "WOG$", "OKKO", "SOCAR", "УКРЗАЛІЗНИЦЯ", "UKRZALIZN",
      "МЕТРОПОЛІТЕН", "ТАКСІ",
    ]],
    ["Travel", [
      "BOOKING.COM", "BOOKING", "AIRBNB", "RYANAIR", "WIZZAIR", "WIZZ AIR", "LUFTHANSA", "EASYJET", "HOTEL",
      "HOSTEL", "TRIP.COM", "ГОТЕЛЬ",
    ]],
    ["Investments", ["XTB", "BROKER", "ETF$", "INTERACTIVE BROKERS", "TRADING 212", "REVOLUT TRADING", "BINANCE", "ОВДП"]],
    ["Education", [
      "UNIVERSITY", "UNIWERSYTET", "BOOTCAMP", "COURSERA", "UDEMY", "DUOLINGO", "LEETCODE", "PROMETHEUS", "УНІВЕРСИТЕТ",
      "КУРСИ$",
    ]],
    ["Business Services", ["GOOGLE ADS", "FACEBK", "FB.ME", "META ADS"]],
    ["AI Tools", ["OPENAI", "CHATGPT", "ANTHROPIC", "CLAUDE", "MIDJOURNEY", "PERPLEXITY", "ELEVENLABS", "REPLICATE", "HEYGEN", "CURSOR$"]],
    ["Cloud & Dev", [
      "GITHUB", "VERCEL", "CLOUDFLARE", "DIGITALOCEAN", "HEROKU", "RAILWAY", "HETZNER", "AWS$", "AMAZON WEB SERVICES",
      "GOOGLE CLOUD", "WORKSPACE", "NAMECHEAP", "GODADDY", "MAILGUN", "N8N",
    ]],
    ["Subscriptions & Apps", [
      "NETFLIX", "SPOTIFY", "YOUTUBE", "APPLE.COM", "ICLOUD", "GOOGLE", "DISNEY", "HBO", "MEGOGO", "PATREON",
      "NOTION", "FIGMA", "ADOBE", "CANVA", "GRAMMARLY", "AUDIOBOOK", "PADDLE",
    ]],
    ["Accounting", ["ACCOUNTING", "BIURO RACHUNKOWE", "INFAKT", "WFIRMA", "БУХГАЛТЕР"]],
    ["Social Security", ["ZUS$", "SOCIAL SECURITY", "SOCIAL INSURANCE", "ЄСВ", "ЄДИНИЙ СОЦІАЛЬНИЙ"]],
    ["Income Tax & VAT", ["INCOME TAX", "VAT-", "VAT7", "PIT-", "PIT28", "SKARBOW", "PODATEK", "ПДФО", "ПОДАТОК", "ЄДИНИЙ ПОДАТОК", "ВІЙСЬКОВИЙ ЗБІР"]],
    ["Taxes & Gov", ["URZAD", "GOVERNMENT", "COURT FEE", "ДПС$", "ДЕРЖАВН", "ШТРАФ"]],
    ["Insurance", ["INSURANCE", "PZU", "UBEZPIECZ", "СТРАХУВАН"]],
    ["Personal Care", [
      "DM-DROGERIE", "DM DROGERIE", "BOOTS$", "WATSONS", "ВОТСОНС",
      "BARBER", "FRYZJER", "SALON FRYZ", "ROSSMANN", "HEBE", "NOTINO", "DOUGLAS", "SEPHORA", "EVA$", "PROSTOR", "ПЕРУКАРНЯ",
    ]],
    ["Clothing & Shoes", [
      "ZARA$", "H&M", "HM PL", "RESERVED", "SINSAY", "CROPP", "LPP", "CCC$", "DEICHMANN", "PULL & BEAR", "PULL&BEAR",
      "NEW YORKER", "UNIQLO", "ZALANDO", "SHEIN", "NIKE", "ADIDAS", "INTERTOP",
    ]],
    ["Electronics", [
      "MEDIA EXPERT", "MEDIAEXPERT", "RTV EURO", "X-KOM", "XKOM", "MORELE", "KOMPUTRONIK", "NEONET", "MEDIAMARKT",
      "ROZETKA", "РОЗЕТКА", "COMFY", "ФОКСТРОТ", "BEST BUY", "ALLO$",
    ]],
    ["Shopping", ["ALLEGRO", "AMAZON", "EMPIK", "ALIEXPRESS", "ALIPAY", "TEMU", "EBAY", "OLX", "INPOST", "НОВА ПОШТА", "PROM.UA"]],
    ["Online Payments", ["PAYPAL", "PAYU", "PAYPRO", "TPAY", "PAYNOW", "PRZELEWY24", "BLUE MEDIA", "LIQPAY", "WAYFORPAY", "PORTMONE"]],
  ] as [TransactionCategory, string[]][]
).map(([category, tokens]) => [category, compile(tokens)]);

export interface CategorizeInput {
  description: string;
  merchant?: string | null;
  amount: number;
  isInternalTransfer?: boolean;
}

/** Built-in guess for a new row. User rules and manual edits are applied later, on read. */
export const categorize = ({ description, merchant, amount, isInternalTransfer }: CategorizeInput): TransactionCategory => {
  if (isInternalTransfer) return "Internal Transfer";
  const text = normalizeText(`${description} ${merchant ?? ""}`);
  if (amount > 0) {
    if (INCOME.test(text)) return "Income";
    // A company that pays in and is no known shop is most likely an employer or a client.
    const sender = normalizeText(merchant || description);
    return COMPANY.test(sender) && !RETURNED.test(text) && !RULES.some(([, pattern]) => pattern.test(sender)) ? "Income" : "Other Income";
  }
  return RULES.find(([, pattern]) => pattern.test(text))?.[0] ?? "Other Expense";
};

/** User rules with their text normalized once, ready for {@link matchRule} over many rows. */
export const prepareRules = <C extends string>(rules: readonly { pattern: string; category: C }[]) =>
  rules.map(({ pattern, category }) => ({ needle: normalizeText(pattern), category }));

/** First user rule whose text is contained in the row (rules are given newest first). */
export const matchRule = <C extends string>(rules: readonly { needle: string; category: C }[], text: string): C | null => {
  if (rules.length === 0) return null;
  const haystack = normalizeText(text);
  return rules.find((rule) => haystack.includes(rule.needle))?.category ?? null;
};

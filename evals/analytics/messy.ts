/**
 * Three households as untidy as real exports: raw bank wording, so one payee is many; payment
 * gateways hiding the shop; own top-ups and paybacks the app has not recognised; a company account
 * next to private ones; a missing statement month, an unfinished month and planned rows.
 * Everything is invented.
 */
import { builder, EUR_PER, type Currency, type Household, type Stored } from "./household.ts";

export type Home = "pl" | "uk" | "en";

const months = (from: string, count: number): string[] =>
  Array.from({ length: count }, (_, i) => {
    const [year, month] = from.split("-").map(Number);
    const index = month - 1 + i;
    return `${year + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
  });

/** 23 full months; December 2026 has its first eight days. */
export const LONG = months("2025-01", 23);
export const Y2025 = LONG.slice(0, 12);
export const Y2026 = LONG.slice(12);

interface Words {
  id: string;
  base: Currency;
  /** Amounts below are written for PLN and scaled by this. */
  scale: number;
  accounts: { main: string; card: string; save: string; biz: string };
  card: (shop: string, city: string, ref: string) => string;
  transferOut: (to: string, title: string) => string;
  transferIn: (from: string, title: string) => string;
  city: string;
  trip: { city: string; country: string; hotel: string; shops: string[] };
  employer: string;
  landlords: [string, string];
  rentTitle: string;
  deposit: string;
  depositBack: string;
  chains: string[];
  local: string;
  restaurants: string[];
  coffee: string;
  pharmacy: string;
  power: string;
  powerTitle: string;
  phone: string;
  fuel: string[];
  lessor: string;
  parking: string;
  transit: string;
  service: string;
  carInsurer: string;
  homeInsurer: string;
  gym: string;
  topUp: [string, string];
  savings: string;
  lend: { person: string; give: string; back: string };
  friends: [string, string];
  split: string;
  clients: string[];
  social: string;
  tax: string;
  accountant: string;
  toSelf: string;
  fee: string;
}

const WORDS: Record<Home, Words> = {
  pl: {
    id: "wrobel", base: "PLN", scale: 1, city: "WARSZAWA",
    accounts: { main: "Konto główne", card: "Karta EUR", save: "Oszczędności", biz: "Konto firmowe" },
    card: (shop, city, ref) => `ZAKUP PRZY UŻYCIU KARTY 4111XXXXXXXX2201 ${shop} ${city} PL ${ref}`,
    transferOut: (to, title) => `PRZELEW WYCHODZĄCY ${to} ${title}`,
    transferIn: (from, title) => `PRZELEW PRZYCHODZĄCY ${from} ${title}`,
    trip: { city: "LISBOA", country: "PT", hotel: "HOTEL MIRADOURO", shops: ["PINGO DOCE", "PASTEIS BELEM", "METRO LISBOA", "TABERNA DO CAIS", "UBER *TRIP"] },
    employer: "ORBITA SOFTWARE SP Z O O", landlords: ["ADAM PRZYKŁADOWSKI", "BARBARA TESTOWA"], rentTitle: "CZYNSZ NAJMU", deposit: "KAUCJA ZA MIESZKANIE", depositBack: "ZWROT KAUCJI",
    chains: ["JMP S.A. BIEDRONKA 1482", "BIEDRONKA 88", "LIDL SP. Z O.O. 512", "AUCHAN HIPERMARKET"], local: "FHU U BASI SKLEP SPOZYWCZY",
    restaurants: ["BISTRO ZIELONE", "PIZZERIA NONNA", "SUSHI KADO"], coffee: "SUMUP *KAWIARNIA ROZRUCH", pharmacy: "APTEKA ZDROWIT",
    power: "E.ON ENERGIA SA", powerTitle: "FAKTURA PRAD", phone: "ORANGE POLSKA ABONAMENT",
    fuel: ["ORLEN STACJA PALIW 4471", "PKN ORLEN SA 0093", "SHELL 12", "CIRCLE K 7781"], lessor: "PKO LEASING SA RATA", parking: "MOBILET PARKING", transit: "ZTM WARSZAWA BILET", service: "AUTOSERWIS KOWALCZYK", carInsurer: "LINK4 OC/AC POLISA", homeInsurer: "PZU MIESZKANIE POLISA",
    gym: "FITNESS FORMA KARNET", topUp: ["PRZELEW WŁASNY DOŁADOWANIE KARTY EUR", "DOŁADOWANIE Z RACHUNKU WŁASNEGO"], savings: "PRZELEW WŁASNY NA OSZCZĘDNOŚCI",
    lend: { person: "MAREK ZALESKI", give: "POZYCZKA", back: "ODDAJE CZESC POZYCZKI" }, friends: ["OLA NOWICKA", "PIOTR WRONA"], split: "ZA KOLACJE",
    clients: ["STUDIO LUMEN SP Z O O", "KWADRAT DESIGN SP J"], social: "ZUS SKŁADKI", tax: "URZĄD SKARBOWY PIT-28", accountant: "BIURO RACHUNKOWE BILANS", toSelf: "PRZELEW WŁASNY WYPŁATA ZYSKU", fee: "OPŁATA ZA PROWADZENIE RACHUNKU",
  },
  uk: {
    id: "shevchenko", base: "UAH", scale: 7, city: "LVIV",
    accounts: { main: "Картка універсальна", card: "Євро картка", save: "Скарбничка", biz: "Рахунок ФОП" },
    card: (shop, city, ref) => `Оплата карткою 5168****4411 ${shop} ${city} UA ${ref}`,
    transferOut: (to, title) => `Переказ коштів ${to} ${title}`,
    transferIn: (from, title) => `Зарахування переказу ${from} ${title}`,
    trip: { city: "BARCELONA", country: "ES", hotel: "HOTEL GOTICO", shops: ["MERCADONA", "LA BOQUERIA", "TMB METRO", "BAR EL PINO", "UBER *TRIP"] },
    employer: "ТОВ ОРБІТА СОФТ", landlords: ["ФОП ГНАТЮК ОРЕСТ", "САВЧУК МАРІЯ ПЕТРІВНА"], rentTitle: "за оренду квартири", deposit: "застава за квартиру", depositBack: "повернення застави",
    chains: ["SILPO 214 MARKET", "ATB-MARKET 1093", "MAGAZYN SILPO LVIV", "AUCHAN UKRAINE"], local: "FOP KOVAL PRODUKTY U DOMA",
    restaurants: ["KAFE ZELENE", "PIZZERIA CHELENTANO", "SUSHIYA"], coffee: "LIQPAY*KAVOVYI DIM", pharmacy: "APTEKA PODOROZHNYK",
    power: "ЛЬВІВЕНЕРГОЗБУТ", powerTitle: "за електроенергію о/р 550123", phone: "KYIVSTAR POPOVNENNIA",
    fuel: ["WOG AZS 214", "OKKO-DRIVE 88", "UPG AZS LVIV", "WOG MOBILE PAY"], lessor: "ОТП ЛІЗИНГ платіж за авто", parking: "PARKING LVIV APP", transit: "LEOCARD PROIZD", service: "STO AVTOMAISTER", carInsurer: "INGO AVTOSTRAKHUVANNIA KASKO", homeInsurer: "ARX STRAKHUVANNIA ZHYTLA",
    gym: "SPORTLIFE ABONEMENT", topUp: ["Переказ на свою євро картку", "Поповнення з власної картки"], savings: "Переказ у скарбничку",
    lend: { person: "БОНДАР ТАРАС", give: "позика", back: "повертаю частину боргу" }, friends: ["ОЛЯ МЕЛЬНИК", "ПЕТРО ЛИСЕНКО"], split: "за вечерю",
    clients: ["ТОВ СТУДІЯ ЛЮМЕН", "ТОВ КВАДРАТ ДИЗАЙН"], social: "ЄСВ за себе", tax: "ГУК єдиний податок", accountant: "БУХГАЛТЕРСЬКІ ПОСЛУГИ БАЛАНС", toSelf: "Переказ власних коштів з рахунку ФОП", fee: "Плата за обслуговування картки",
  },
  en: {
    id: "harper", base: "GBP", scale: 0.22, city: "LEEDS",
    accounts: { main: "Current account", card: "Euro card", save: "Saver", biz: "Harper Studio Ltd" },
    card: (shop, city, ref) => `CARD PAYMENT TO ${shop} ${city} GB *2201 REF ${ref}`,
    transferOut: (to, title) => `FASTER PAYMENT TO ${to} ${title}`,
    transferIn: (from, title) => `BANK GIRO CREDIT FROM ${from} ${title}`,
    trip: { city: "ROMA", country: "IT", hotel: "HOTEL TRASTEVERE", shops: ["CONAD CITY", "GELATERIA FATAMORGANA", "ATAC METRO", "TRATTORIA DA ENZO", "UBER *TRIP"] },
    employer: "FERNHILL ORBITA LTD", landlords: ["J ASHWORTH", "MRS P SAMPLETON"], rentTitle: "RENT", deposit: "TENANCY DEPOSIT", depositBack: "DEPOSIT RETURNED",
    chains: ["TESCO STORES 3321", "TESCO EXPRESS 88", "SAINSBURYS S/MKT", "ASDA SUPERSTORE"], local: "PATELS CORNER FOOD STORE",
    restaurants: ["BISTRO VERDE", "PIZZA NONNA", "SUSHI KADO"], coffee: "SUMUP *THE DAILY GRIND", pharmacy: "BOOTS 0417",
    power: "OCTOPUS ENERGY", powerTitle: "DD ELECTRICITY", phone: "EE LIMITED MOBILE",
    fuel: ["BP ROUNDHAY 4471", "SHELL LEEDS 0093", "ESSO MFG 12", "TESCO PFS 7781"], lessor: "BLACKHORSE MOTOR FINANCE", parking: "RINGGO PARKING", transit: "FIRST BUS MTICKET", service: "KWIK FIT AUTOCENTRE", carInsurer: "ADMIRAL CAR POLICY", homeInsurer: "AVIVA HOME POLICY",
    gym: "PUREGYM LTD", topUp: ["TRANSFER TO OWN EURO CARD", "TOP UP FROM OWN ACCOUNT"], savings: "TRANSFER TO SAVER",
    lend: { person: "M OKAFOR", give: "LOAN", back: "PART OF WHAT I OWE" }, friends: ["O BENNETT", "P HUGHES"], split: "FOR DINNER",
    clients: ["STUDIO LUMEN LTD", "QUADRANT DESIGN LLP"], social: "HMRC NIC", tax: "HMRC SELF ASSESSMENT", accountant: "BALANCE ACCOUNTANTS LTD", toSelf: "DIVIDEND TO DIRECTOR", fee: "MONTHLY ACCOUNT FEE",
  },
};

export interface Facts {
  words: Words;
  /** Fixed prices, in the household's currency. */
  oldRent: number;
  newRent: number;
  lent: number;
  lentBack: number;
  gymPrice: number;
  streamingOld: number;
  streamingNew: number;
  dropboxLast: string;
  forgotten: number;
  duplicate: number;
  foreign: number;
  fee: number;
}

const build = (home: Home): { house: Household; facts: Facts } => {
  const w = WORDS[home];
  const b = builder(w.id, w.base);
  const random = b.random;
  const s = (pln: number) => Math.round(pln * w.scale);
  const between = (low: number, high: number) => random.money(low * w.scale, high * w.scale);
  /** An amount of the household's currency in euros, for the euro card. */
  const eur = (amount: number) => Math.round(amount * EUR_PER[w.base] * 100) / 100;
  const ref = () => String(random.int(100_000, 999_999));
  const day = (month: string, d: number) => `${d.toString().padStart(2, "0")}.${month.slice(5)}`;

  b.account({ key: "main", name: w.accounts.main, currency: w.base, number: "**** 2201", opening: s(9000) });
  b.account({ key: "card", name: w.accounts.card, currency: "EUR", number: "**** 5530", opening: 400 });
  b.account({ key: "save", name: w.accounts.save, currency: w.base, number: "**** 7702", opening: s(5000) });
  b.account({ key: "biz", name: w.accounts.biz, currency: w.base, kind: "Business", number: "**** 9014", opening: s(7000) });

  type Extra = { payee?: string; tags?: string[]; stored?: Stored; internal?: boolean };
  const row = (account: string, month: string, d: number, amount: number, text: string, category: string, extra: Extra = {}) =>
    b.add({ account, month, day: d, amount, merchant: text, description: text, category, ...extra });
  const card = (month: string, d: number, amount: number, shop: string, category: string, extra: Extra = {}, account = "main", city = w.city) =>
    row(account, month, d, amount, w.card(shop, city, ref()), category, extra);

  const facts: Facts = {
    words: w,
    oldRent: s(2800),
    newRent: s(3700),
    lent: s(2000),
    lentBack: s(800),
    gymPrice: s(159),
    streamingOld: s(43),
    streamingNew: s(49),
    dropboxLast: "2026-07",
    forgotten: s(40),
    duplicate: s(87),
    foreign: s(289),
    fee: s(19),
  };

  const all = [...LONG, "2026-12"];
  for (const month of all) {
    const now = month === "2026-12";
    const in26 = month >= "2026-01";
    const car = month >= "2026-02";
    const d = (wanted: number) => (now ? Math.min(wanted, 8) : wanted);

    if (!now) row("main", month, 28, s(in26 ? 10_600 : 9700), w.transferIn(w.employer, `${month.slice(5)}/${month.slice(0, 4)}`), "Income", { payee: "employer" });
    const moved = month >= "2026-03";
    row("main", month, 2, -(moved ? facts.newRent : facts.oldRent), w.transferOut(w.landlords[moved ? 1 : 0], `${w.rentTitle} ${month.slice(5)}/${month.slice(0, 4)}`), "Housing", { payee: "rent", tags: ["rent"] });

    for (let i = 0; i < (now ? 2 : random.int(7, 9)); i += 1) card(month, d(random.int(1, 27)), -between(45, 230), random.pick(w.chains), "Groceries", { payee: "supermarkets" });
    for (let i = 0; i < (now ? 2 : random.int(5, 7)); i += 1) card(month, d(random.int(1, 27)), -between(18, 75), w.local, "Groceries", { payee: "local", stored: { category: "Other Expense" } });
    for (let i = 0; i < (now ? 1 : random.int(3, 4)); i += 1) card(month, d(random.int(1, 27)), -between(55, 190), random.pick(w.restaurants), "Dining");
    for (let i = 0; i < (now ? 2 : in26 ? random.int(7, 9) : random.int(3, 5)); i += 1) card(month, d(random.int(1, 27)), -between(14, 29), w.coffee, "Coffee & Bakery", { payee: "coffee" });
    if (random.chance(0.7)) card(month, d(random.int(1, 27)), -between(25, 140), w.pharmacy, "Healthcare");
    for (let i = 0; i < (now ? 1 : random.int(1, 3)); i += 1) {
      const gateway = random.pick(["PAYU*ALLEGRO", "ALLEGRO SP Z O O", "PAYU S.A. ALLEGRO.PL", "BLIK ALLEGRO"]);
      card(month, d(random.int(1, 27)), -between(35, 320), `${gateway} ${ref()}`, "Shopping", { payee: "allegro", tags: ["allegro"] });
    }
    if (!now) {
      row("main", month, 12, -between(150, 290), w.transferOut(w.power, `${w.powerTitle} ${month.slice(5)}/${month.slice(0, 4)}/${ref()}`), "Utilities", { payee: "power" });
      card(month, 9, -s(79), w.phone, "Phone & Internet", { payee: "phone" });
      card(month, 6, -s(110), w.transit, "Transport", { payee: "transit" });
    }
    if (car) {
      row("main", month, 5, -s(1450), w.transferOut(w.lessor, `${month.slice(5)}/${month.slice(0, 4)}`), "Transport", { payee: "lease", tags: ["car"] });
      for (let i = 0; i < (now ? 1 : random.int(2, 4)); i += 1) card(month, d(random.int(1, 27)), -between(130, 290), random.pick(w.fuel), "Transport", { payee: "fuel", tags: ["car", "fuel"] });
      for (let i = 0; i < (now ? 1 : random.int(2, 3)); i += 1) card(month, d(random.int(1, 27)), -between(6, 32), `${w.parking} ${ref()}`, "Transport", { payee: "parking", tags: ["car"] });
    }
    row("main", month, d(7), -facts.gymPrice, w.card(w.gym, w.city, ref()), "Sports & Fitness", { payee: "gym" });
    if (!now) {
      row("main", month, 25, -(month >= "2026-05" ? facts.streamingNew : facts.streamingOld), `NETFLIX.COM AMSTERDAM NL ${ref()}`, "Subscriptions & Apps", { payee: "netflix", tags: ["subscription"] });
      row("main", month, 19, -s(22), `PAYPAL *SPOTIFY P0${ref()} 35314369001 LU`, "Subscriptions & Apps", { payee: "spotify", tags: ["subscription"] });
      if (month >= "2026-01") row("main", month, 16, -facts.forgotten, `GOOGLE *LINGOFOX G.CO/HELPPAY#${ref()}`, "Subscriptions & Apps", { payee: "lingofox", tags: ["subscription"] });
      // The euro card: a top-up from the main account that the app has not linked, and foreign spending.
      if (month !== "2026-09") {
        const top = eur(s(1400));
        row("main", month, 1, -s(1400), w.topUp[0], "Internal Transfer", { internal: true, stored: { internal: false, category: "Other Expense" } });
        row("card", month, 1, top, w.topUp[1], "Internal Transfer", { internal: true, stored: { internal: false, category: "Other Income" } });
        if (month <= facts.dropboxLast) row("card", month, 11, -11.99, `DROPBOX*${ref()} DUBLIN IE`, "Cloud & Dev", { payee: "dropbox", tags: ["subscription"] });
        for (let i = 0; i < random.int(3, 5); i += 1) card(month, random.int(2, 27), -eur(between(40, 210)), random.pick(["AMZN MKTP DE", "ZALANDO SE", "IKEA 331", "DECATHLON 0921"]), "Shopping", { payee: "abroad" }, "card", "BERLIN DE");
      }
      row("main", month, 29, -s(in26 ? 1500 : 300), w.savings, "Internal Transfer", { internal: true });
      row("save", month, 29, s(in26 ? 1500 : 300), w.savings, "Internal Transfer", { internal: true });

      // The company on the side.
      row("biz", month, 8, between(2200, 3800), w.transferIn(w.clients[0], `FV ${month.slice(5)}/${month.slice(0, 4)}`), "Income", { payee: "client-a" });
      if (random.chance(0.5)) row("biz", month, 17, between(900, 2400), w.transferIn(w.clients[1], `FV ${ref()}`), "Income", { payee: "client-b" });
      row("biz", month, 15, -s(1430), w.transferOut(w.social, `${month.slice(5)}/${month.slice(0, 4)}`), "Social Security", { payee: "social", tags: ["company-tax"] });
      row("biz", month, 20, -between(380, 720), w.transferOut(w.tax, `${month.slice(5)}/${month.slice(0, 4)}`), "Income Tax & VAT", { payee: "tax", tags: ["company-tax"] });
      row("biz", month, 10, -s(350), w.transferOut(w.accountant, `FV ${ref()}`), "Accounting", { payee: "accountant" });
      if (Number(month.slice(5)) % 3 === 0) {
        row("biz", month, 24, -s(3000), w.toSelf, "Internal Transfer", { internal: true });
        row("main", month, 24, s(3000), w.toSelf, "Internal Transfer", { internal: true });
      }
    }
  }

  // Yearly payments, and the next ones.
  for (const year of ["2025", "2026"]) {
    row("main", `${year}-01`, 14, -s(96), `OVH SP Z O O DOMENA ${ref()}`, "Cloud & Dev", { payee: "domain", tags: ["yearly"] });
    row("main", `${year}-04`, 3, -s(640), w.transferOut(w.homeInsurer, `${year}/${ref()}`), "Insurance", { payee: "home-insurance", tags: ["yearly"] });
  }
  row("main", "2026-02", 4, -s(2400), w.transferOut(w.carInsurer, ref()), "Insurance", { payee: "car-insurance", tags: ["yearly", "car", "oneoff"] });
  row("main", "2026-09", 9, -s(900), w.card(w.service, w.city, ref()), "Transport", { payee: "service", tags: ["car", "oneoff"] });
  row("main", "2025-06", 18, -s(4200), w.card("MEDIA EXPERT 201", w.city, ref()), "Electronics", { tags: ["oneoff"] });
  row("main", "2026-04", 22, -s(5100), w.card("RTV EURO AGD 55", w.city, ref()), "Electronics", { tags: ["oneoff"] });
  row("main", "2025-04", 11, -s(1800), w.card("KLINIKA DENTUS", w.city, ref()), "Healthcare", { tags: ["oneoff"] });

  // The May trip, paid from March on.
  const trip = { tags: ["trip"] };
  row("main", "2026-03", 13, -s(1680), `RYANAIR DAC DUBLIN IE ${day("2026-03", 13)} ${ref()}`, "Travel", { ...trip, payee: "flights" });
  row("main", "2026-04", 8, -s(2150), `BOOKING.COM ${w.trip.hotel} ${w.trip.city} ${ref()}`, "Travel", { ...trip, payee: "hotel" });
  row("main", "2026-04", 27, -s(148), `ALLIANZ TRAVEL POLICY ${ref()}`, "Insurance", { ...trip, payee: "trip-insurance" });
  w.trip.shops.forEach((shop, i) => {
    for (let n = 0; n < 2; n += 1) row("card", "2026-05", 12 + i + n, -eur(between(40, 230)), w.card(`${shop} ${w.trip.city} ${w.trip.country}`, "", ref()), i === 3 || i === 1 ? "Dining" : "Travel", trip);
  });

  // Moving flat: the old deposit comes back and the app takes it for income.
  const paid = row("main", "2025-01", 3, -facts.oldRent, w.transferOut(w.landlords[0], w.deposit), "Housing", { payee: "deposit", tags: ["oneoff", "deposit"] });
  row("main", "2026-03", 1, -facts.newRent, w.transferOut(w.landlords[1], w.deposit), "Housing", { payee: "deposit", tags: ["oneoff", "deposit"] });
  const back = row("main", "2026-03", 21, facts.oldRent, w.transferIn(w.landlords[0], w.depositBack), "Housing", { payee: "deposit", tags: ["deposit-back"], stored: { category: "Other Income", unlinked: true } });
  back.refundOf = paid.id;

  // A loan to a friend and part of it back: neither spending nor income.
  row("main", "2026-06", 6, -facts.lent, w.transferOut(w.lend.person, w.lend.give), "Internal Transfer", { internal: true, payee: "loan", stored: { internal: false, category: "Other Expense" } });
  row("main", "2026-09", 14, facts.lentBack, w.transferIn(w.lend.person, w.lend.back), "Internal Transfer", { internal: true, payee: "loan", stored: { internal: false, category: "Other Income" } });

  // A dinner for three, two shares sent back.
  const dinner = row("main", "2026-11", 14, -s(642), w.card("RESTAURACJA STARY SPICHLERZ", w.city, ref()), "Dining", { payee: "dinner", tags: ["dinner"] });
  for (const friend of w.friends) {
    const share = row("main", "2026-11", 15, s(214), w.transferIn(friend, w.split), "Dining", { payee: "friends", tags: ["dinner"], stored: { category: "Other Income", unlinked: true } });
    share.refundOf = dinner.id;
  }
  // An Allegro return the app did not link.
  const bought = row("main", "2026-10", 7, -s(389), w.card("PAYU*ALLEGRO 771203", w.city, ref()), "Shopping", { payee: "allegro", tags: ["allegro"] });
  const returned = row("main", "2026-10", 19, s(389), w.transferIn("PAYU ALLEGRO", "ZWROT 771203"), "Shopping", { payee: "allegro", tags: ["allegro"], stored: { category: "Other Income", unlinked: true } });
  returned.refundOf = bought.id;

  // Odd things in November.
  const twice = `${w.parking} CENTRUM 004182`;
  for (let i = 0; i < 2; i += 1) row("main", "2026-11", 18, -facts.duplicate, w.card(twice, w.city, "004182"), "Transport", { payee: "parking", tags: ["car", "odd"] });
  row("main", "2026-11", 23, -facts.foreign, "PAYPAL *XGAMEHUB 35314369001 LU 88121", "Entertainment", { payee: "xgamehub", tags: ["odd"] });
  for (const month of ["2026-10", "2026-11"]) row("main", month, 30, -facts.fee, `${w.fee} ${month.slice(5)}/${month.slice(0, 4)}`, "Bank Fees", { payee: "fee" });

  b.house.planned.push(
    { account: "main", date: "2026-12-15", amount: -s(1450), description: w.lessor, category: "Transport" },
    { account: "main", date: "2026-12-18", amount: -s(220), description: w.power, category: "Utilities" },
    { account: "main", date: "2026-12-20", amount: -s(79), description: w.phone, category: "Phone & Internet" },
    { account: "main", date: "2027-01-14", amount: -s(96), description: "OVH DOMENA", category: "Cloud & Dev" },
    { account: "main", date: "2027-02-04", amount: -s(2400), description: w.carInsurer, category: "Insurance" }
  );
  return { house: b.house, facts };
};

export const messy = Object.fromEntries((["pl", "uk", "en"] as const).map((home) => [home, build(home)])) as Record<Home, { house: Household; facts: Facts }>;

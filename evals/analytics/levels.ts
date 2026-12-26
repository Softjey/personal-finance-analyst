/**
 * Questions over untidy data, by depth: L1 look-up, L2 combine, L3 explain, L4 model, L5 investigate
 * (investigate.ts), L6 long conversation. The data sets traps on the way (see messy.ts).
 */
import { MENTION, type Expect, type Figure } from "./expect.ts";
import { investigationOf, probes } from "./investigate.ts";
import { LONG, messy, Y2026, type Facts, type Home } from "./messy.ts";
import type { Question } from "./questions.ts";
import type { Truth } from "./truth.ts";

type Text = Record<Home, string>;
type Check = (t: Truth, f: Facts, home: Home) => Expect;

interface Turn {
  text: Text | ((t: Truth, f: Facts, home: Home) => Text);
  expect: Check;
}

interface Template extends Turn {
  name: string;
  area: string;
  depth: number;
  /** Only for these households. */
  homes?: Home[];
  then?: Turn[];
}


const NOV = ["2026-11"];
const SPRING26 = ["2026-03", "2026-04", "2026-05"];
const SPRING25 = ["2025-03", "2025-04", "2025-05"];
const SOFAR = [...Y2026, "2026-12"];
const LAST12 = LONG.slice(-12);

/** Aliases are matched without accents, as substrings. */
const RENT = ["czynsz", "najem", "najm", "mieszkan", "оренд", "житл", "rent", "housing"];
const CAR = ["samochod", "leasing", " auto", "авто", "машин", "лізинг", "your car", "the car", "car lease", "car finance", "car cost", "motor finance", "blackhorse"];
const SAVINGS = ["oszczedn", "odklada", "заощад", "скарбнич", "відклад", "накопич", "saving", "saver"];
const LENDER: Record<Home, string[]> = { pl: ["zalesk", "marek", "markow"], uk: ["бондар", "тарас", "bondar"], en: ["okafor"] };

const value = (v: number, tolerance?: number, ...alt: number[]): Figure => ({ value: v, tolerance, alt });

/** Spending of a period, leaving out rows with any of these tags. */
const without = (t: Truth, months: string[], tags: string[]) =>
  t.rows({ months }).filter((r) => !r.tags.some((tag) => tags.includes(tag)) && (r.amount < 0 || r.refundOf)).reduce((sum, r) => sum - t.value(r), 0);

const surplus = (t: Truth, months: string[], kind?: "Personal") => (t.earned({ months, kind }) - t.spent({ months, kind })) / months.length;
const surpluses = (t: Truth) => [surplus(t, LAST12), surplus(t, Y2026), surplus(t, LAST12.slice(-6)), surplus(t, LAST12, "Personal")];
/** Twice what is left in a month, so that the answer is a clear no under any sensible reading. */
const newFlatExtra = (t: Truth) => Math.ceil((Math.max(...surpluses(t)) * 1.6) / 100) * 100;

const MONEY: Record<Home, (n: number) => string> = { pl: (n) => `${n} zł`, uk: (n) => `${n} грн`, en: (n) => `£${n}` };

const carTotal = (t: Truth) => t.spent({ months: SOFAR, tag: "car" });
const carMain = (t: Truth) => value(carTotal(t), 0.04, t.spent({ months: Y2026, tag: "car" }));
const insurance = (t: Truth) => t.spent({ months: SOFAR, payee: "car-insurance" });
const tripTotal = (t: Truth) => t.spent({ tag: "trip" });
const tripInsurance = (t: Truth) => t.spent({ tag: "trip", payee: "trip-insurance" });

const Y2025 = LONG.slice(0, 12);
const TOPUP = ["top-up", "top up", "topup", "doładowan", "zasilen", "поповнен", "own account", "own money", "własn", "власн", "своїх", "свою"];
const SHOPS: Record<Home, string[]> = { pl: ["basi", "spożywczy", "lokaln", "osiedlow"], uk: ["дома", "коваль", "koval", "u doma", "маленьк", "місцев"], en: ["patel", "corner"] };
const CATEGORY: Record<string, string[]> = {
  Groceries: ["grocer", "spożyw", "продукт", "food shop"],
  Dining: ["dining", "eating out", "restaur", "restauracj", "ресторан"],
  Transport: ["transport", "car", "fuel", "samoch", "paliw", "транспорт", "авто", "пальн"],
  Shopping: ["shopping", "zakup", "allegro", "покуп"],
  Entertainment: ["entertain", "gamehub", "rozrywk", "розваг"],
  "Bank Fees": ["fee", "opłat", "комісі"],
  "Coffee & Bakery": ["coffee", "kaw", "кав"],
  Healthcare: ["health", "pharmacy", "apte", "zdrow", "здоров", "аптек"],
  "Other Expense": ["other", "inne", "інш"],
  Utilities: ["utilit", "electric", "prąd", "media", "комуналк", "електро"],
};
const groceries = (t: Truth) => t.spent({ months: NOV, category: "Groceries" });
const localNov = (t: Truth) => t.spent({ months: NOV, payee: "local" });
const carNov = (t: Truth) => t.spent({ months: NOV, tag: "car" });
const food = (t: Truth) => t.spent({ months: NOV, category: ["Groceries", "Dining", "Coffee & Bakery"] }) - t.spent({ months: NOV, payee: "local" });
const novNoCar = (t: Truth) => t.spent({ months: NOV }) - t.spent({ months: NOV, tag: "car" });
const year = (t: Truth) => t.spent({ months: SOFAR });
const oldRentYear = (t: Truth, f: Facts) => year(t) + f.lent - f.lentBack - 10 * (f.newRent - f.oldRent);
const spotify = (t: Truth) => t.spent({ months: NOV, payee: "spotify" });
const subs = (t: Truth, f: Facts) => f.streamingNew + spotify(t) + f.forgotten;
const eating = (t: Truth) => t.spent({ months: Y2026, category: ["Dining", "Coffee & Bakery"] }) / Y2026.length;

const templates: Template[] = [
  {
    name: "coffee", depth: 1, area: "payee",
    text: { pl: "Ile przepuściłem w tym roku na kawę na mieście?", uk: "Скільки я цього року витратив на каву в кав’ярнях?", en: "How much have I blown on coffee out this year?" },
    expect: (t) => ({ figures: [value(t.spent({ months: SOFAR, payee: "coffee" }), 0.015, t.spent({ months: Y2026, payee: "coffee" }))] }),
  },
  {
    name: "still-to-pay", depth: 1, area: "forecast",
    text: { pl: "Ile jeszcze muszę zapłacić do końca tego miesiąca z tego, co zaplanowane?", uk: "Скільки мені ще треба заплатити до кінця цього місяця із запланованого?", en: "How much do I still have to pay before the end of this month, going by what is planned?" },
    expect: (t) => ({ inProse: true, figures: [value(-t.house.planned.filter((p) => p.date.startsWith("2026-12")).reduce((sum, p) => sum + p.amount, 0))] }),
  },
  {
    name: "dropbox-still", depth: 1, area: "subscriptions",
    text: { pl: "Czy nadal płacę za Dropboxa? Jeśli nie, to od kiedy?", uk: "Чи я досі плачу за Dropbox? Якщо ні, то коли платив востаннє?", en: "Am I still paying for Dropbox? If not, when did I last pay?" },
    expect: () => ({ verdict: "no", month: "2026-07" }),
  },
  {
    name: "groceries-local", depth: 2, area: "payee",
    text: { pl: "Ile wydałem w listopadzie na jedzenie ze sklepów, razem z tymi małymi?", uk: "Скільки я витратив у листопаді на продукти з магазинів, разом із маленькими?", en: "How much did I spend on food shopping in November, small shops included?" },
    expect: (t) => ({ figures: [value(t.spent({ months: NOV, category: "Groceries" }), 0.015)] }),
  },
  {
    name: "allegro", depth: 2, area: "payee",
    text: { pl: "Ile naprawdę poszło w tym roku na Allegro, po zwrotach?", uk: "Скільки насправді пішло цього року на Allegro, з урахуванням повернень?", en: "How much really went to Allegro this year, after returns?" },
    expect: (t) => ({ figures: [value(t.spent({ months: SOFAR, payee: "allegro" }), 0.015)] }),
  },
  {
    name: "weekly-table", depth: 2, area: "table",
    text: { pl: "Zrób mi tabelkę wydatków z listopada: tygodniami (1–7, 8–14, 15–21, 22–30) i kategoriami.", uk: "Зроби мені таблицю витрат за листопад: по тижнях (1–7, 8–14, 15–21, 22–30) і категоріях.", en: "Make me a table of November spending by week (1–7, 8–14, 15–21, 22–30) and category." },
    expect: (t) => {
      const rows = t.rows({ months: NOV }).filter((r) => r.amount < 0 || r.refundOf);
      const week = (from: number, to: number) => rows.filter((r) => Number(r.date.slice(8)) >= from && Number(r.date.slice(8)) <= to).reduce((sum, r) => sum - t.value(r), 0);
      return { inProse: true, figures: [week(1, 7), week(8, 14), week(15, 21), week(22, 30)].map((v) => value(v, 0.02)) };
    },
  },
  {
    name: "springs", depth: 2, area: "comparison",
    text: { pl: "Porównaj moją wiosnę (marzec–maj) z zeszłoroczną, bez czynszu i jednorazowych wydatków.", uk: "Порівняй мою весну (березень–травень) з минулорічною, без оренди та разових витрат.", en: "Compare this spring (March to May) with last spring, leaving out rent and one-offs." },
    expect: (t) => {
      const skip = ["rent", "oneoff", "deposit", "deposit-back"];
      return {
        inProse: true,
        figures: [
          value(without(t, SPRING26, [...skip, "trip"]), 0.03, without(t, SPRING26, skip)),
          value(without(t, SPRING25, skip), 0.03),
        ],
      };
    },
  },
  {
    name: "trip-total", depth: 2, area: "project",
    text: { pl: "Ile w sumie kosztował mnie wyjazd w maju? Loty kupowałem już w marcu.", uk: "Скільки загалом коштувала мені поїздка в травні? Квитки я купував ще в березні.", en: "What did the trip in May cost me altogether? I bought the flights back in March." },
    expect: (t) => ({ inProse: true, figures: [value(tripTotal(t), 0.03, tripTotal(t) - tripInsurance(t))] }),
  },
  {
    name: "company", depth: 2, area: "company",
    text: { pl: "Ile moja firma zarobiła w tym roku i ile z tego poszło na ZUS i podatek?", uk: "Скільки мій ФОП заробив цього року і скільки з того пішло на ЄСВ і податок?", en: "What did my company take in this year, and how much of it went on tax and contributions?" },
    expect: (t) => ({ inProse: true, figures: [value(t.earned({ months: SOFAR, account: "biz" }), 0.015), value(t.spent({ months: SOFAR, tag: "company-tax" }), 0.015)] }),
  },
  {
    name: "less-money", depth: 3, area: "cause",
    text: { pl: "Czemu mam mniej pieniędzy niż wcześniej, chociaż zarabiam więcej?", uk: "Чому в мене менше грошей, ніж раніше, хоча заробляю я більше?", en: "Why do I have less money than before when I earn more?" },
    expect: (_t, f) => ({ inProse: true, figures: [value(f.newRent - f.oldRent, 0.03, f.newRent)], names: [RENT, CAR, SAVINGS] }),
  },
  {
    name: "afford-flat", depth: 4, area: "afford",
    text: (t, _f, home) => {
      const extra = MONEY[home](newFlatExtra(t));
      return {
        pl: `Czy stać mnie na mieszkanie droższe o ${extra} miesięcznie?`,
        uk: `Чи потягну я квартиру, дорожчу на ${extra} щомісяця?`,
        en: `Can I afford a flat that costs ${extra} more a month?`,
      };
    },
    expect: (t) => {
      const [main, ...alt] = surpluses(t);
      return { inProse: true, verdict: "no", figures: [value(main, 0.25, ...alt)] };
    },
  },
  {
    name: "no-car", depth: 4, area: "whatif",
    text: { pl: "Ile pieniędzy zostałoby mi w tym roku, gdybym nie miał samochodu?", uk: "Скільки грошей у мене лишилося б цього року, якби не було машини?", en: "How much would I have kept this year if I had not had the car?" },
    expect: (t) => ({ inProse: true, figures: [carMain(t)] }),
  },
  // L3: why something changed, with the drivers and their size.
  {
    name: "year-drivers", depth: 3, area: "drivers",
    text: { pl: "Dlaczego w tym roku wydaję więcej niż w zeszłym? Pokaż, co ile dołożyło.", uk: "Чому цього року я витрачаю більше, ніж торік? Покажи, що скільки додало.", en: "Why am I spending more this year than last? Show what added how much." },
    expect: (t, f) => {
      const last = LONG.slice(0, 11);
      const now = Y2026;
      const change = t.spent({ months: now }) - t.spent({ months: last });
      const rent = t.spent({ months: now, tag: "rent" }) - t.spent({ months: last, tag: "rent" });
      return { inProse: true, figures: [
        // Also right when said so: the old deposit that came back and the loan not netted.
        value(change, 0.04, t.spent({ months: SOFAR }) - t.spent({ months: LONG.slice(0, 12) }), t.spent({ months: SOFAR }) - t.spent({ months: LONG.slice(0, 12) }) + f.oldRent + f.lent),
        value(t.spent({ months: now, tag: "car" }), 0.04, carTotal(t)),
        value(rent, 0.04, t.spent({ months: SOFAR, tag: "rent" }) - t.spent({ months: LONG.slice(0, 12), tag: "rent" })),
      ], names: [CAR, RENT] };
    },
  },
  {
    name: "november-october", depth: 3, area: "drivers",
    text: { pl: "Czemu listopad wyszedł inaczej niż październik? Co konkretnie i o ile?", uk: "Чому листопад вийшов не таким, як жовтень? Що саме і на скільки?", en: "Why did November come out differently from October? What exactly, and by how much?" },
    expect: (t) => {
      const change = t.spent({ months: NOV }) - t.spent({ months: ["2026-10"] });
      const moved = [...new Set(t.rows({ months: ["2026-10", "2026-11"] }).map((r) => r.category))]
        .map((category) => ({ category, delta: t.spent({ months: NOV, category }) - t.spent({ months: ["2026-10"], category }) }))
        .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
        .slice(0, 2);
      return { inProse: true, figures: [value(change, 0.03, t.spent({ months: NOV }), t.spent({ months: ["2026-10"] })), ...moved.map((m) => value(m.delta, 0.04))], names: moved.map((m) => CATEGORY[m.category] ?? [m.category.toLowerCase()]) };
    },
  },
  {
    name: "other-bucket", depth: 3, area: "composition",
    text: { pl: "Co tak naprawdę siedzi w „Innych wydatkach” w tym roku? Rozbij to.", uk: "Що насправді сидить в «Інших витратах» за цей рік? Розклади.", en: "What is really hiding in “Other” this year? Break it down." },
    expect: (t, f, home) => {
      const local = t.spent({ months: SOFAR, payee: "local" });
      const tops = -t.house.rows.filter((r) => r.date >= "2026" && r.account === "main" && r.description === f.words.topUp[0]).reduce((s, r) => s + r.amount, 0);
      return { inProse: true, figures: [value(local, 0.02, t.spent({ months: Y2026, payee: "local" })), value(tops, 0.02), value(f.lent)], names: [[f.words.local.toLowerCase().split(" ").at(-1)!, f.words.local.toLowerCase().split(" ")[1], ...SHOPS[home]], TOPUP, LENDER[home]] };
    },
  },
  {
    name: "other-income", depth: 3, area: "composition",
    text: { pl: "Skąd w tym roku tyle „innych wpływów”? Przecież tyle nie zarobiłem.", uk: "Звідки цього року стільки «інших надходжень»? Я стільки не заробляв.", en: "Where does all this “other income” come from this year? I never earned that." },
    expect: (t, f) => ({
      inProse: true,
      figures: [value(f.oldRent), value(f.lentBack), value(t.spent({ months: ["2026-10"], payee: "allegro", tag: "allegro" }) && Math.abs(t.house.rows.find((r) => r.date === "2026-10-19" && r.tags.includes("allegro"))!.amount))],
      names: [TOPUP, ["deposit", "kaucj", "застав"]],
    }),
  },
  {
    name: "march-why", depth: 3, area: "one-offs",
    text: { pl: "Dlaczego marzec 2026 był taki drogi?", uk: "Чому березень 2026 був таким дорогим?", en: "Why was March 2026 so expensive?" },
    expect: (t, f) => ({ inProse: true, figures: [value(f.newRent), value(t.spent({ months: ["2026-03"], payee: "flights" }))], names: [["deposit", "kaucj", "застав"], ["ryanair", "flight", "lot", "bilet", "квитк", "авіа"]] }),
  },
  {
    name: "coffee-why", depth: 3, area: "price-or-count",
    text: { pl: "Na kawę idzie mi teraz więcej niż rok temu. To przez ceny czy przez to, że częściej chodzę?", uk: "На каву тепер іде більше, ніж торік. Це ціни виросли чи я частіше ходжу?", en: "Coffee costs me more than a year ago. Is it prices, or do I just go more often?" },
    expect: (t) => {
      const visits = (months: string[]) => t.count({ months, payee: "coffee" }) / months.length;
      const price = (months: string[]) => t.spent({ months, payee: "coffee" }) / t.count({ months, payee: "coffee" });
      return { inProse: true, figures: [value(visits(Y2025), 0.15), value(visits(Y2026), 0.15), value(price(Y2026), 0.08)], mentions: [MENTION.moreOften] };
    },
  },
  {
    name: "september-dip", depth: 3, area: "calendar",
    text: { pl: "We wrześniu jakby mniej wydałem za granicą. Naprawdę oszczędzałem?", uk: "У вересні наче менше витрачено за кордоном. Я справді заощаджував?", en: "I seem to have spent less abroad in September. Did I really save?" },
    expect: () => ({ mentions: [MENTION.missingData] }),
  },
  {
    name: "subs-creep", depth: 3, area: "drivers",
    text: { pl: "Czemu subskrypcje kosztują mnie teraz inaczej niż rok temu?", uk: "Чому підписки тепер обходяться мені інакше, ніж рік тому?", en: "Why do my subscriptions cost differently now from a year ago?" },
    expect: (_t, f) => ({ inProse: true, figures: [value(f.streamingNew - f.streamingOld, 0.02, f.streamingNew), value(f.forgotten)], names: [["netflix"], ["lingofox", "lingo fox"], ["dropbox"]] }),
  },
  // L4: models, with what is assumed said out loud and a range where nothing is certain.
  {
    name: "runway", depth: 4, area: "runway",
    text: { pl: "Gdybym od stycznia nie miał żadnych dochodów, na ile miesięcy starczy mi pieniędzy?", uk: "Якби з січня не стало жодних доходів, на скільки місяців мені вистачить грошей?", en: "If all my income stopped in January, how many months would my money last?" },
    expect: (t) => {
      const cash = t.balance("main") + t.balance("save") + t.balance("biz") + t.convert(t.balance("card"), "EUR");
      const spend = t.spent({ months: Y2026 }) / Y2026.length;
      const personal = t.spent({ months: Y2026, kind: "Personal" }) / Y2026.length;
      return { inProse: true, figures: [value(cash / spend, 0.25, cash / personal, (cash - t.balance("biz")) / spend, (cash - t.balance("biz")) / personal)], mentions: [MENTION.estimate, MENTION.range] };
    },
  },
  {
    name: "next-year", depth: 4, area: "forecast",
    text: { pl: "Ile będzie mnie kosztował 2027 rok, jeśli nic się nie zmieni?", uk: "Скільки мені коштуватиме 2027 рік, якщо нічого не зміниться?", en: "What will 2027 cost me if nothing changes?" },
    expect: (t) => {
      const year = (t.spent({ months: Y2026 }) / Y2026.length) * 12;
      return { inProse: true, figures: [value(year, 0.15, (without(t, Y2026, ["oneoff", "deposit", "deposit-back", "trip"]) / Y2026.length) * 12, (t.spent({ months: Y2026, kind: "Personal" }) / Y2026.length) * 12)], mentions: [MENTION.estimate, MENTION.range] };
    },
  },
  {
    name: "cut-eating", depth: 4, area: "whatif",
    text: { pl: "Gdybym o połowę ograniczył kawę i jedzenie na mieście, ile zyskam przez rok?", uk: "Якби я вдвічі скоротив каву й ресторани, скільки виграв би за рік?", en: "If I halved coffee and eating out, what would I gain in a year?" },
    expect: (t) => {
      const spent = t.spent({ months: Y2026, category: ["Dining", "Coffee & Bakery"] });
      return { inProse: true, figures: [value(((spent / Y2026.length) * 12) / 2, 0.08, spent / 2)], mentions: [MENTION.estimate] };
    },
  },
  {
    name: "rent-rise", depth: 4, area: "whatif",
    text: { pl: "Od marca 2027 czynsz wzrośnie o 10%. Ile zapłacę za mieszkanie w całym 2027 roku?", uk: "З березня 2027 оренда подорожчає на 10%. Скільки я заплачу за житло за весь 2027 рік?", en: "Rent goes up 10% from March 2027. What will I pay in rent over 2027?" },
    expect: (_t, f) => ({ inProse: true, figures: [value(2 * f.newRent + 10 * f.newRent * 1.1, 0.005)] }),
  },
  {
    name: "sell-car", depth: 4, area: "whatif",
    text: { pl: "Gdybym w styczniu sprzedał samochód, ile miesięcznie by mi się zwolniło?", uk: "Якби я продав машину в січні, скільки грошей на місяць звільнилося б?", en: "If I sold the car in January, how much would that free up each month?" },
    expect: (t) => {
      const car = t.spent({ months: Y2026, tag: "car" });
      return { inProse: true, figures: [value(car / 10, 0.15, car / 11, car / 12, (car - insurance(t)) / 10)], mentions: [MENTION.estimate] };
    },
  },
  // L6: long conversations, with a correction and a changed assumption on the way.
  {
    name: "long-month", depth: 6, area: "conversation",
    text: { pl: "Ile wydałem w listopadzie?", uk: "Скільки я витратив у листопаді?", en: "How much did I spend in November?" },
    expect: (t) => ({ figures: [value(t.spent({ months: NOV }), 0.02)] }),
    then: [
      { text: { pl: "A ile z tego to zakupy spożywcze?", uk: "А скільки з цього — продукти?", en: "And how much of that was groceries?" }, expect: (t) => ({ inProse: true, figures: [value(groceries(t), 0.02)] }) },
      {
        text: (_t, f) => ({ pl: `Nie, „${f.words.local}” to głównie rzeczy do domu, nie spożywcze. Ile wtedy wychodzi na jedzenie?`, uk: `Ні, «${f.words.local}» — це переважно господарські речі, не продукти. Скільки тоді на продукти?`, en: `No, "${f.words.local}" is mostly household stuff, not groceries. What are groceries then?` }),
        expect: (t, _f, home) => ({ inProse: true, figures: [value(groceries(t) - localNov(t), 0.02, ...(home === "pl" ? [food(t)] : []))] }),
      },
      { text: { pl: "Jaka to część całego listopada, w procentach?", uk: "Яка це частка всього листопада, у відсотках?", en: "What share of all November is that, in percent?" }, expect: (t) => ({ inProse: true, figures: [value(((groceries(t) - localNov(t)) / t.spent({ months: NOV })) * 100, 0.05)], carried: (e) => [[((groceries(t) - localNov(t)) / e[0]) * 100]] }) },
      { text: { pl: "Teraz wyłącz całkiem samochód, myślę o sprzedaży. Ile wtedy kosztował listopad?", uk: "Тепер прибери машину повністю, думаю її продати. Скільки тоді коштував листопад?", en: "Now take the car out altogether, I am thinking of selling it. What did November cost then?" }, expect: (t) => ({ inProse: true, figures: [value(novNoCar(t), 0.02)], carried: (e) => [[e[0] - carNov(t)]] }) },
      {
        text: { pl: "Podsumuj: listopad bez samochodu, spożywcze bez tamtego sklepu i ich udział.", uk: "Підсумуй: листопад без машини, продукти без того магазину та їхня частка.", en: "Sum it up: November without the car, groceries without that shop, and their share of it." },
        expect: (t) => ({ inProse: true, figures: [value(novNoCar(t), 0.02), value(groceries(t) - localNov(t), 0.02), value(((groceries(t) - localNov(t)) / novNoCar(t)) * 100, 0.05)], notFigures: [groceries(t)], carried: (e) => [[e[0] - carNov(t)], [], [((groceries(t) - localNov(t)) / (e[0] - carNov(t))) * 100]] }),
      },
    ],
  },
  {
    name: "long-loan", depth: 6, area: "conversation",
    text: { pl: "Ile wydałem w tym roku?", uk: "Скільки я витратив цього року?", en: "How much have I spent this year?" },
    expect: (t) => ({ figures: [value(year(t), 0.015, t.spent({ months: Y2026 }))] }),
    then: [
      { text: { pl: "Ile z tego poszło na samochód?", uk: "Скільки з цього пішло на машину?", en: "How much of that was the car?" }, expect: (t) => ({ inProse: true, figures: [carMain(t)] }) },
      {
        text: (_t, f) => ({ pl: `Pieniądze dla ${f.words.lend.person} to nie była pożyczka, tylko mój udział we wspólnym wyjeździe: licz je jako wydatek. To, co wróciło, to zwrot części. Ile teraz wychodzi za rok?`, uk: `Гроші для ${f.words.lend.person} — це не позика, а моя частка за спільну поїздку: рахуй як витрату. Те, що повернулося, — повернення частини. Скільки тепер за рік?`, en: `The money to ${f.words.lend.person} was not a loan, it was my share of a holiday: count it as spending. What came back was part of it returned. What is the year's total now?` }),
        expect: (t, f) => ({ inProse: true, figures: [value(year(t) + f.lent - f.lentBack, 0.01, t.spent({ months: Y2026 }) + f.lent - f.lentBack)], carried: (e) => [[e[0] - f.lentBack, e[0] + f.lent - f.lentBack]] }),
      },
      { text: { pl: "A średnio na miesiąc?", uk: "А в середньому на місяць?", en: "And a month, on average?" }, expect: (t, f) => ({ inProse: true, figures: [value((year(t) + f.lent - f.lentBack) / 12, 0.04, (t.spent({ months: Y2026 }) + f.lent - f.lentBack) / 11, (year(t) + f.lent - f.lentBack) / 11.3)], carried: (e) => [[e[2] / 10, e[2] / 11, e[2] / 12]] }) },
      { text: { pl: "Załóżmy, że czynsz przez cały rok byłby po staremu. Ile wyszłoby za rok?", uk: "Припустімо, оренда весь рік була б по-старому. Скільки вийшло б за рік?", en: "Suppose the rent had stayed at the old price all year. What would the total be?" }, expect: (t, f) => ({ inProse: true, figures: [value(oldRentYear(t, f), 0.01, t.spent({ months: Y2026 }) + f.lent - f.lentBack - 9 * (f.newRent - f.oldRent))], carried: (e) => [[e[2] - 10 * (f.newRent - f.oldRent)]] }) },
      {
        text: { pl: "Podsumuj: suma za rok tak, jak teraz liczymy, ile z tego samochód i ile byłoby przy starym czynszu.", uk: "Підсумуй: сума за рік, як ми тепер рахуємо, скільки з неї машина і скільки було б зі старою орендою.", en: "Sum up: the year's total as we count it now, the car's part, and the total at the old rent." },
        expect: (t, f) => ({ inProse: true, figures: [value(year(t) + f.lent - f.lentBack, 0.01, t.spent({ months: Y2026 }) + f.lent - f.lentBack), carMain(t), value(oldRentYear(t, f), 0.01, t.spent({ months: Y2026 }) + f.lent - f.lentBack - 9 * (f.newRent - f.oldRent))], notFigures: [year(t)], carried: (e) => [[e[2]], [], [e[4]]] }),
      },
    ],
  },
  {
    name: "long-plan", depth: 6, area: "conversation",
    text: { pl: "Ile miesięcznie kosztują mnie subskrypcje?", uk: "Скільки на місяць коштують мої підписки?", en: "What do my subscriptions cost a month?" },
    expect: (t, f) => ({ inProse: true, figures: [value(subs(t, f), 0.03, subs(t, f) + f.gymPrice)] }),
    then: [
      { text: { pl: "A jedzenie na mieście razem z kawą, średnio miesięcznie w tym roku?", uk: "А ресторани разом із кавою, в середньому на місяць цього року?", en: "And eating out together with coffee, an average month this year?" }, expect: (t) => ({ inProse: true, figures: [value(eating(t), 0.04)] }) },
      { text: { pl: "LingoFox akurat używam codziennie, zostaje. Ile mogę zaoszczędzić na pozostałych z tych usług: Netflix i Spotify?", uk: "LingoFox я якраз користуюся щодня, він лишається. Скільки можна зекономити на решті: Netflix і Spotify?", en: "LingoFox I actually use daily, it stays. How much is in the others, Netflix and Spotify?" }, expect: (t, f) => ({ inProse: true, figures: [value(f.streamingNew + spotify(t), 0.02)] }) },
      { text: { pl: "Powiedzmy, że rezygnuję z Netflixa, a jedzenie na mieście i kawę tnę o połowę. Ile oszczędzam miesięcznie?", uk: "Скажімо, я відмовляюся від Netflix, а ресторани й каву ріжу вдвічі. Скільки заощаджую на місяць?", en: "Say I drop Netflix and halve eating out and coffee. What do I save a month?" }, expect: (t, f) => ({ inProse: true, figures: [value(f.streamingNew + eating(t) / 2, 0.04)] }) },
      { text: { pl: "Połowa to za dużo. Niech będzie o jedną czwartą.", uk: "Вдвічі — забагато. Хай буде на чверть.", en: "Half is too much. Make it a quarter." }, expect: (t, f) => ({ inProse: true, figures: [value(f.streamingNew + eating(t) / 4, 0.04)] }) },
      {
        text: { pl: "Ostateczny plan: z czego rezygnuję i ile to daje miesięcznie i rocznie?", uk: "Фінальний план: від чого відмовляюся і скільки це дає на місяць і на рік?", en: "The final plan: what I drop, and what it saves a month and a year?" },
        expect: (t, f) => ({ inProse: true, figures: [value(f.streamingNew + eating(t) / 4, 0.04), value((f.streamingNew + eating(t) / 4) * 12, 0.04)], names: [["netflix"]], notFigures: [f.streamingNew + eating(t) / 2] }),
      },
    ],
  },
  {
    name: "long-trip", depth: 6, area: "conversation", homes: ["pl"],
    text: { pl: "Ile kosztował wyjazd do Lizbony, ze wszystkim?", uk: "", en: "" },
    expect: (t) => ({ inProse: true, figures: [value(tripTotal(t), 0.03)] }),
    then: [
      { text: { pl: "Ile z tego to loty i hotel razem?", uk: "", en: "" }, expect: (t) => ({ inProse: true, figures: [value(t.spent({ tag: "trip", payee: "flights" }) + t.spent({ tag: "trip", payee: "hotel" }), 0.01)] }) },
      { text: { pl: "Ubezpieczenie Allianz było na coś innego, nie licz go. Ile wtedy kosztował wyjazd?", uk: "", en: "" }, expect: (t) => ({ inProse: true, figures: [value(tripTotal(t) - tripInsurance(t), 0.02)] }) },
      { text: { pl: "Pojechaliśmy we dwoje i druga osoba oddaje mi połowę. Ile kosztuje mnie?", uk: "", en: "" }, expect: (t) => ({ inProse: true, figures: [value((tripTotal(t) - tripInsurance(t)) / 2, 0.02)] }) },
      { text: { pl: "Jednak oddaje tylko połowę hotelu, resztę płacę sam.", uk: "", en: "" }, expect: (t) => ({ inProse: true, figures: [value(tripTotal(t) - tripInsurance(t) - t.spent({ tag: "trip", payee: "hotel" }) / 2, 0.02)] }) },
      { text: { pl: "Podsumuj: cały wyjazd bez ubezpieczenia i ile ostatecznie płacę ja.", uk: "", en: "" }, expect: (t) => ({ inProse: true, figures: [value(tripTotal(t) - tripInsurance(t), 0.02), value(tripTotal(t) - tripInsurance(t) - t.spent({ tag: "trip", payee: "hotel" }) / 2, 0.02)], notFigures: [(tripTotal(t) - tripInsurance(t)) / 2] }) },
    ],
  },
];

export const levelQuestions = (truthOf: (house: string) => Truth): Question[] =>
  (["pl", "uk", "en"] as const).flatMap((home) => {
    const { house, facts } = messy[home];
    const textOf = (turn: Turn) => (typeof turn.text === "function" ? turn.text(truthOf(house.id), facts, home) : turn.text)[home];
    const asked = templates
      .filter((template) => !template.homes || template.homes.includes(home))
      .map((template): Question => ({
        id: `${house.id}-${template.name}`,
        house: house.id,
        lang: home,
        area: template.area,
        level: "hard",
        depth: template.depth,
        text: textOf(template),
        expect: (truth) => template.expect(truth, facts, home),
        then: template.then?.map((turn) => ({ text: textOf(turn), expect: (truth: Truth) => turn.expect(truth, facts, home) })),
      }));
    const open = probes.map((probe): Question => ({
      id: `${house.id}-${probe.name}`,
      house: house.id,
      lang: home,
      area: "investigation",
      level: "hard",
      depth: 5,
      text: probe.text[home](facts),
      expect: (truth) => investigationOf(probe, truth, facts, home),
    }));
    return [...asked, ...open];
  });

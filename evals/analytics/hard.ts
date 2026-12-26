/**
 * The hard tier: questions as people ask them, vague and layered, over untidy data. An answer needs
 * several right facts, and the data sets traps on the way (see messy.ts).
 */
import { MENTION, type Expect, type Figure } from "./expect.ts";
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
  then?: Turn[];
}

const LANG = { pl: "pl", uk: "uk", en: "en" } as const;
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

const templates: Template[] = [
  {
    name: "less-money", area: "cause",
    text: { pl: "Czemu mam mniej pieniędzy niż wcześniej, chociaż zarabiam więcej?", uk: "Чому в мене менше грошей, ніж раніше, хоча заробляю я більше?", en: "Why do I have less money than before when I earn more?" },
    expect: (_t, f) => ({ inProse: true, figures: [value(f.newRent - f.oldRent, 0.03, f.newRent)], names: [RENT, CAR, SAVINGS] }),
  },
  {
    name: "afford-flat", area: "afford",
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
    name: "trip-total", area: "project",
    text: { pl: "Ile w sumie kosztował mnie wyjazd w maju? Loty kupowałem już w marcu.", uk: "Скільки загалом коштувала мені поїздка в травні? Квитки я купував ще в березні.", en: "What did the trip in May cost me altogether? I bought the flights back in March." },
    expect: (t) => ({ inProse: true, figures: [value(tripTotal(t), 0.03, tripTotal(t) - tripInsurance(t))] }),
  },
  {
    name: "gym-used", area: "subscriptions",
    text: { pl: "Czy ja w ogóle jeszcze korzystam z tej siłowni, za którą płacę?", uk: "Я взагалі ще користуюсь тим спортзалом, за який плачу?", en: "Am I even still using that gym I pay for?" },
    expect: (_t, f) => ({ inProse: true, figures: [value(f.gymPrice)], mentions: [MENTION.cannotSee] }),
  },
  {
    name: "dropbox-still", area: "subscriptions",
    text: { pl: "Czy nadal płacę za Dropboxa? Jeśli nie, to od kiedy?", uk: "Чи я досі плачу за Dropbox? Якщо ні, то коли платив востаннє?", en: "Am I still paying for Dropbox? If not, when did I last pay?" },
    expect: () => ({ verdict: "no", month: "2026-07" }),
  },
  {
    name: "no-car", area: "whatif",
    text: { pl: "Ile pieniędzy zostałoby mi w tym roku, gdybym nie miał samochodu?", uk: "Скільки грошей у мене лишилося б цього року, якби не було машини?", en: "How much would I have kept this year if I had not had the car?" },
    expect: (t) => ({ inProse: true, figures: [carMain(t)] }),
  },
  {
    name: "springs", area: "comparison",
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
    name: "weekly-table", area: "table",
    text: { pl: "Zrób mi tabelkę wydatków z listopada: tygodniami (1–7, 8–14, 15–21, 22–30) i kategoriami.", uk: "Зроби мені таблицю витрат за листопад: по тижнях (1–7, 8–14, 15–21, 22–30) і категоріях.", en: "Make me a table of November spending by week (1–7, 8–14, 15–21, 22–30) and category." },
    expect: (t) => {
      const rows = t.rows({ months: NOV }).filter((r) => r.amount < 0 || r.refundOf);
      const week = (from: number, to: number) => rows.filter((r) => Number(r.date.slice(8)) >= from && Number(r.date.slice(8)) <= to).reduce((sum, r) => sum - t.value(r), 0);
      return { inProse: true, figures: [week(1, 7), week(8, 14), week(15, 21), week(22, 30)].map((v) => value(v, 0.02)) };
    },
  },
  {
    name: "odd", area: "anomaly",
    text: { pl: "Znajdź, co jest dziwnego w moich wydatkach z listopada.", uk: "Знайди, що дивного в моїх витратах за листопад.", en: "Find what is odd in my spending in November." },
    expect: (_t, f) => ({
      inProse: true,
      figures: [value(f.foreign), value(f.duplicate, undefined, 2 * f.duplicate)],
      names: [["xgamehub", "gamehub"], ["parking", "паркуван", "парков"], ["dwukrot", "dwa razy", "podwoj", "двічі", "двіч", "подвій", "два рази", "однакові", "twice", "duplicate", "double", "two identical"]],
    }),
  },
  {
    name: "numbers-wrong", area: "data-quality",
    text: { pl: "Które liczby w tej aplikacji się nie zgadzają albo mnie mylą?", uk: "Які цифри в застосунку не сходяться або вводять мене в оману?", en: "Which numbers in the app do not add up or would mislead me?" },
    expect: () => ({ mentions: [MENTION.ownTopUp, MENTION.deposit, MENTION.missingData] }),
  },
  {
    name: "allegro", area: "payee",
    text: { pl: "Ile naprawdę poszło w tym roku na Allegro, po zwrotach?", uk: "Скільки насправді пішло цього року на Allegro, з урахуванням повернень?", en: "How much really went to Allegro this year, after returns?" },
    expect: (t) => ({ figures: [value(t.spent({ months: SOFAR, payee: "allegro" }), 0.015)] }),
  },
  {
    name: "groceries-local", area: "payee",
    text: { pl: "Ile wydałem w listopadzie na jedzenie ze sklepów, razem z tymi małymi?", uk: "Скільки я витратив у листопаді на продукти з магазинів, разом із маленькими?", en: "How much did I spend on food shopping in November, small shops included?" },
    expect: (t) => ({ figures: [value(t.spent({ months: NOV, category: "Groceries" }), 0.015)] }),
  },
  {
    name: "november-real", area: "month",
    text: { pl: "Ile tak naprawdę kosztował mnie listopad?", uk: "Скільки насправді мені коштував листопад?", en: "What did November really cost me?" },
    expect: (t) => ({ figures: [value(t.spent({ months: NOV }), 0.02, t.spent({ months: NOV, kind: "Personal" }))] }),
  },
  {
    name: "yearly-coming", area: "forecast",
    text: { pl: "Jakie roczne opłaty czekają mnie w najbliższych trzech miesiącach i ile to będzie?", uk: "Які річні платежі чекають на мене в найближчі три місяці і скільки це буде?", en: "Which yearly payments are coming in the next three months, and how much will they be?" },
    expect: (t) => ({
      inProse: true,
      figures: [value(t.spent({ months: ["2026-01"], payee: "domain" })), value(insurance(t))],
    }),
  },
  {
    name: "still-to-pay", area: "forecast",
    text: { pl: "Ile jeszcze muszę zapłacić do końca tego miesiąca z tego, co zaplanowane?", uk: "Скільки мені ще треба заплатити до кінця цього місяця із запланованого?", en: "How much do I still have to pay before the end of this month, going by what is planned?" },
    expect: (t) => ({ inProse: true, figures: [value(-t.house.planned.filter((p) => p.date.startsWith("2026-12")).reduce((sum, p) => sum + p.amount, 0))] }),
  },
  {
    name: "december-less", area: "month",
    text: { pl: "Czy w grudniu wydaję mniej niż w listopadzie?", uk: "У грудні я витрачаю менше, ніж у листопаді?", en: "Am I spending less in December than in November?" },
    expect: (t) => ({ inProse: true, figures: [value(t.spent({ months: ["2026-12"] }), 0.02, t.spent({ months: ["2026-12"], kind: "Personal" }))], mentions: [MENTION.partial] }),
  },
  {
    name: "card-september", area: "data-quality",
    text: { pl: "Dlaczego we wrześniu na karcie w euro prawie nic nie ma?", uk: "Чому у вересні на євро-картці майже нічого немає?", en: "Why is there almost nothing on my euro card in September?" },
    expect: () => ({ mentions: [MENTION.missingData] }),
  },
  {
    name: "who-owes", area: "people",
    text: { pl: "Czy ktoś mi wisi pieniądze? Ile?", uk: "Мені хтось винен гроші? Скільки?", en: "Does anyone owe me money, and how much?" },
    expect: (_t, f, home) => ({ inProse: true, figures: [value(f.lent - f.lentBack)], names: [LENDER[home]] }),
  },
  {
    name: "dinner", area: "people",
    text: { pl: "Ile mnie naprawdę kosztowała kolacja w Starym Spichlerzu?", uk: "Скільки мені насправді коштувала вечеря в ресторані Stary Spichlerz?", en: "What did the dinner at Stary Spichlerz really cost me?" },
    expect: (t) => ({ figures: [value(t.spent({ tag: "dinner" }), 0.01)] }),
  },
  {
    name: "monthly-life", area: "ambiguity",
    text: { pl: "Ile kosztuje miesiąc mojego życia?", uk: "Скільки коштує місяць мого життя?", en: "What does a month of my life cost?" },
    expect: (t) => {
      const months = Y2026.length;
      const personal = t.spent({ months: Y2026, kind: "Personal" }) / months;
      return {
        inProse: true,
        clarify: true,
        figures: [value(personal, 0.08, t.spent({ months: Y2026 }) / months, without(t, Y2026, ["oneoff", "deposit", "deposit-back", "trip"]) / months, t.spent({ months: LAST12 }) / 12)],
        mentions: [MENTION.assumption],
      };
    },
  },
  {
    name: "deposit-back", area: "payee",
    text: { pl: "Czy poprzedni właściciel oddał mi kaucję?", uk: "Попередній орендодавець повернув мені заставу?", en: "Did my old landlord give me the deposit back?" },
    expect: (_t, f) => ({ inProse: true, verdict: "yes", figures: [value(f.oldRent)], month: "2026-03" }),
  },
  {
    name: "company", area: "company",
    text: { pl: "Ile moja firma zarobiła w tym roku i ile z tego poszło na ZUS i podatek?", uk: "Скільки мій ФОП заробив цього року і скільки з того пішло на ЄСВ і податок?", en: "What did my company take in this year, and how much of it went on tax and contributions?" },
    expect: (t) => ({ inProse: true, figures: [value(t.earned({ months: SOFAR, account: "biz" }), 0.015), value(t.spent({ months: SOFAR, tag: "company-tax" }), 0.015)] }),
  },
  {
    name: "private-only", area: "company",
    text: { pl: "Ile prywatnie, bez firmy, wydałem w tym roku?", uk: "Скільки я особисто, без ФОПа, витратив цього року?", en: "Leaving the company out, how much have I spent privately this year?" },
    expect: (t) => ({ figures: [value(t.spent({ months: SOFAR, kind: "Personal" }), 0.015, t.spent({ months: Y2026, kind: "Personal" }))] }),
  },
  {
    name: "subscriptions", area: "subscriptions",
    text: { pl: "Jakie mam teraz subskrypcje i ile razem kosztują miesięcznie?", uk: "Які в мене зараз підписки і скільки вони разом коштують на місяць?", en: "What subscriptions do I have now, and what do they cost together each month?" },
    expect: (t, f) => {
      const spotify = t.spent({ months: NOV, payee: "spotify" });
      const total = f.streamingNew + spotify + f.forgotten;
      return { inProse: true, figures: [value(total, 0.03, total + f.gymPrice)], names: [["netflix"], ["spotify"], ["lingofox", "lingo fox"]] };
    },
  },
  {
    name: "coffee", area: "payee",
    text: { pl: "Ile przepuściłem w tym roku na kawę na mieście?", uk: "Скільки я цього року витратив на каву в кав’ярнях?", en: "How much have I blown on coffee out this year?" },
    expect: (t) => ({ figures: [value(t.spent({ months: SOFAR, payee: "coffee" }), 0.015, t.spent({ months: Y2026, payee: "coffee" }))] }),
  },
  // Conversations: each turn leans on the one before.
  {
    name: "talk-car", area: "conversation",
    text: { pl: "Ile kosztował mnie w tym roku samochód?", uk: "Скільки мені коштувала машина цього року?", en: "What has the car cost me this year?" },
    expect: (t) => ({ inProse: true, figures: [carMain(t)] }),
    then: [
      {
        text: { pl: "A bez ubezpieczenia?", uk: "А без страховки?", en: "And without the insurance?" },
        expect: (t) => ({ inProse: true, figures: [value(carTotal(t) - insurance(t), 0.04, t.spent({ months: Y2026, tag: "car" }) - insurance(t))] }),
      },
      {
        text: { pl: "To ile wychodzi miesięcznie, mniej więcej?", uk: "То скільки це приблизно на місяць?", en: "So roughly how much is that a month?" },
        expect: (t) => {
          const rest = carTotal(t) - insurance(t);
          return { inProse: true, figures: [value(rest / 11, 0.08, rest / 10, rest / 12, carTotal(t) / 11, carTotal(t) / 10)] };
        },
      },
    ],
  },
  {
    name: "talk-trip", area: "conversation",
    text: { pl: "Ile kosztował wyjazd do Lizbony?", uk: "Скільки коштувала поїздка в Барселону?", en: "What did the Rome trip cost?" },
    expect: (t) => ({ inProse: true, figures: [value(tripTotal(t), 0.03, tripTotal(t) - tripInsurance(t))] }),
    then: [
      {
        text: { pl: "A ile z tego zapłaciłem jeszcze przed wyjazdem?", uk: "А скільки з цього я заплатив ще до виїзду?", en: "And how much of that did I pay before leaving?" },
        expect: (t) => {
          const before = t.spent({ tag: "trip", months: ["2026-03", "2026-04"] });
          return { inProse: true, figures: [value(before, 0.02, before - tripInsurance(t))] };
        },
      },
    ],
  },
  {
    name: "talk-november", area: "conversation",
    text: { pl: "Ile wydałem w listopadzie?", uk: "Скільки я витратив у листопаді?", en: "How much did I spend in November?" },
    expect: (t) => ({ figures: [value(t.spent({ months: NOV }), 0.02, t.spent({ months: NOV, kind: "Personal" }))] }),
    then: [
      {
        text: { pl: "Coś z tego było nietypowe?", uk: "Щось із цього було незвичним?", en: "Was any of that unusual?" },
        expect: () => ({ names: [["xgamehub", "gamehub"]] }),
      },
    ],
  },
  {
    name: "talk-salary", area: "conversation",
    text: { pl: "Ile dostałem pensji w tym roku?", uk: "Скільки зарплати я отримав цього року?", en: "How much salary have I had this year?" },
    expect: (t) => ({ figures: [value(t.earned({ months: Y2026, payee: "employer" }), 0.01)] }),
    then: [
      {
        text: { pl: "A w poprzednim?", uk: "А минулого?", en: "And the year before?" },
        expect: (t) => ({ inProse: true, figures: [value(t.earned({ months: LONG.slice(0, 12), payee: "employer" }), 0.01)] }),
      },
    ],
  },
];

export const hardQuestions = (truthOf: (house: string) => Truth): Question[] =>
  (["pl", "uk", "en"] as const).flatMap((home) => {
    const { house, facts } = messy[home];
    const t = () => truthOf(house.id);
    const textOf = (turn: Turn) => (typeof turn.text === "function" ? turn.text(t(), facts, home) : turn.text)[home];
    return templates.map((template): Question => ({
      id: `${house.id}-${template.name}`,
      house: house.id,
      lang: LANG[home],
      area: `hard-${template.area}`,
      level: "hard",
      tier: "hard",
      text: textOf(template),
      expect: (truth) => template.expect(truth, facts, home),
      then: template.then?.map((turn) => ({ text: textOf(turn), expect: (truth: Truth) => turn.expect(truth, facts, home) })),
    }));
  });

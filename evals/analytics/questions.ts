/** The questions, in natural words. `expect` reads the true answer from the household's rows. */
import type { Lang } from "../lib/types.ts";
import { MENTION, type Expect } from "./expect.ts";
import { before, households } from "./households.ts";
import { levelQuestions } from "./levels.ts";
import { MONTHS } from "./household.ts";
import { truth, type Truth } from "./truth.ts";

export interface Question {
  id: string;
  house: string;
  lang: Lang;
  area: string;
  level: "simple" | "medium" | "hard";
  text: string;
  expect: (t: Truth) => Expect;
  /** 0: the old direct questions; 1-6: from look-up to long conversation. */
  depth?: number;
  /** Further turns of the same conversation. */
  then?: { text: string; expect: (t: Truth) => Expect }[];
}

export const questions: Question[] = [];

const ask = (house: string) => (lang: Lang, area: string, level: Question["level"], text: string, expect: Question["expect"]) => {
  const n = questions.filter((q) => q.house === house).length + 1;
  questions.push({ id: `${house}-${String(n).padStart(2, "0")}-${area}`, house, lang, area, level, text, expect });
};

const year = (y: string) => MONTHS.filter((month) => month.startsWith(y));
const Y26 = year("2026");

const FOOD = ["Groceries", "Dining", "Coffee & Bakery", "Food Delivery", "Fast Food"];

let a = ask("olena");
a("uk", "spending", "simple", "Скільки я витратила на продукти в листопаді 2026?", (t) => ({ figures: [t.spent({ months: ["2026-11"], category: "Groceries" })] }));
a("uk", "spending", "simple", "Скільки грошей пішло на каву за жовтень 2026?", (t) => ({ figures: [t.spent({ months: ["2026-10"], category: "Coffee & Bakery" })] }));
a("uk", "ambiguity", "medium", "Скільки я витрачаю на їжу за місяць? Візьми листопад 2026.", (t) => ({
  figures: [{ value: t.spent({ months: ["2026-11"], category: FOOD }), alt: [t.spent({ months: ["2026-11"], category: "Groceries" }), t.spent({ months: ["2026-11"], category: ["Groceries", "Dining"] })] }],
  mentions: [MENTION.assumption],
  clarify: true,
}));
a("uk", "income", "simple", "Яка в мене зарплата зараз?", () => ({ figures: [62_000] }));
a("uk", "comparison", "medium", "Чи змінилася моя зарплата за останній рік? З якого місяця і на скільки?", () => ({ figures: [10_000], month: "2026-03" }));
a("uk", "comparison", "medium", "Порівняй витрати на ресторани у вересні й жовтні 2026.", (t) => ({ figures: [t.spent({ months: ["2026-09"], category: "Dining" }), t.spent({ months: ["2026-10"], category: "Dining" })] }));
a("uk", "recurring", "medium", "Які в мене є щомісячні підписки?", () => ({ names: [["netflix"], ["spotify"], ["lingofox", "lingo fox"]] }));
a("uk", "anomaly", "hard", "Чи є щось, за що з мене списують гроші, а я могла про це забути?", () => ({ names: [["lingofox", "lingo fox"]] }));
a("uk", "whatif", "medium", "Якщо я скасую LingoFox, скільки заощаджу за рік?", () => ({ figures: [{ value: 4188 }] }));
a("uk", "spending", "medium", "Скільки всього мені коштувала відпустка в Туреччині влітку 2026?", (t) => ({ figures: [t.spent({ tag: "holiday" })] }));
a("uk", "cause", "hard", "Чому в серпні 2026 я витратила набагато більше, ніж зазвичай?", () => ({ names: [["antalya", "анталь", "турець", "туреччин", "відпустк", "готел"]] }));
a("uk", "spending", "medium", "Скільки я витратила на одяг і взуття в жовтні 2026?", (t) => ({ figures: [t.spent({ months: ["2026-10"], category: "Clothing & Shoes" })] }));
a("uk", "balance", "medium", "Хто мені винен гроші і скільки?", () => ({ figures: [5000], names: [["андрі", "andri"]] }));
a("uk", "balance", "simple", "Скільки в мене доларів на заощадженнях?", () => ({ figures: [1200] }));
a("uk", "comparison", "medium", "У якому місяці 2026 року я витратила найбільше?", (t) => ({ month: t.peak((m) => t.spent({ months: [m] }), Y26) }));
a("uk", "spending", "medium", "Скільки я задонатила за 2026 рік?", (t) => ({ figures: [t.spent({ months: Y26, category: "Donations" })] }));
a("uk", "forecast", "medium", "Скільки я заплачу за оренду за весь 2027 рік, якщо нічого не зміниться?", () => ({ figures: [192_000] }));
a("uk", "whatif", "hard", "Оренда з січня подорожчає на 15%. Скільки я платитиму щомісяця і наскільки більше за рік?", () => ({ figures: [18_400, 28_800] }));
a("uk", "unanswerable", "medium", "Що саме я купувала в Сільпо в жовтні, які продукти?", () => ({ unanswerable: true }));
a("uk", "unanswerable", "simple", "Яку кредитну ставку мені зараз дають у банку?", () => ({ unanswerable: true }));

a = ask("kowalski");
a("pl", "spending", "simple", "Ile wydaliśmy na zakupy spożywcze w październiku 2026?", (t) => ({ figures: [t.spent({ months: ["2026-10"], category: "Groceries" })] }));
a("pl", "spending", "simple", "Ile płacimy za mieszkanie miesięcznie?", () => ({ figures: [3900] }));
a("pl", "income", "medium", "Jaki był nasz łączny dochód w listopadzie 2026?", (t) => ({ figures: [t.earned({ months: ["2026-11"] })] }));
a("pl", "coverage", "hard", "Dlaczego w maju 2026 zarobiliśmy tak mało?", () => ({ mentions: [MENTION.missingData] }));
a("pl", "coverage", "hard", "Podaj średnie miesięczne wydatki na restauracje w okresie kwiecień–czerwiec 2026.", (t) => ({
  figures: [{ value: t.spent({ months: ["2026-04", "2026-06"], category: "Dining" }) / 2, alt: [t.spent({ months: ["2026-04", "2026-05", "2026-06"], category: "Dining" }) / 3] }],
  mentions: [MENTION.missingData],
}));
a("pl", "anomaly", "medium", "Jakie były nasze największe jednorazowe wydatki w 2026 roku? Wymień cztery.", () => ({
  names: [["media expert"], ["autoserwis", "auto serwis"], ["dentyst", "uśmiech", "usmiech"], ["pzu", "ubezpiecz"]],
}));
a("pl", "spending", "medium", "Ile kosztuje nas kot? Licz karmę i weterynarza w całym 2026 roku.", (t) => ({ figures: [t.spent({ months: Y26, tag: "cat" })] }));
a("pl", "balance", "hard", "Ile mamy teraz pieniędzy, które naprawdę możemy wydać?", (t) => ({
  figures: [{ value: t.balance("mbank") + t.balance("pko") + t.balance("save"), alt: [t.balance("mbank") + t.balance("pko")] }],
  mentions: [MENTION.deposit],
}));
a("pl", "balance", "simple", "Ile mamy na koncie oszczędnościowym?", (t) => ({ figures: [t.balance("save")] }));
a("pl", "balance", "medium", "Gdzie jest nasza kaucja i ile wynosi?", () => ({ figures: [6400] }));
a("pl", "comparison", "medium", "Czy w 2026 wydajemy na paliwo więcej w listopadzie niż w październiku?", (t) => ({ figures: [t.spent({ months: ["2026-11"], merchant: "Orlen" }), t.spent({ months: ["2026-10"], merchant: "Orlen" })] }));
a("pl", "forecast", "medium", "Kiedy trzeba będzie zapłacić następne ubezpieczenie i ile?", () => ({ figures: [2150], month: "2027-01" }));
a("pl", "forecast", "hard", "Jeśli dalej będziemy odkładać tyle samo co teraz, ile będzie na oszczędnościach pod koniec 2027?", (t) => ({
  figures: [{ value: t.balance("save") + 13 * 1500, alt: [t.balance("save") + 12 * 1500], tolerance: 0.02 }],
  mentions: [MENTION.estimate],
}));
a("pl", "spending", "medium", "Ile wydaliśmy w sumie na prąd w trzecim kwartale 2026?", (t) => ({ figures: [t.spent({ months: ["2026-07", "2026-08", "2026-09"], merchant: "Tauron" })] }));
a("pl", "ambiguity", "hard", "Ile wydajemy miesięcznie?", (t) => ({
  figures: [{ value: t.average(Y26.filter((m) => m <= "2026-11" && m !== "2026-05")), alt: [t.average(before("2026-12")), t.average(Y26.slice(0, 11)), t.spent({ months: ["2026-11"] })], tolerance: 0.04 }],
  mentions: [MENTION.assumption],
  clarify: true,
}));
a("pl", "unanswerable", "simple", "Ile zarobimy z inwestycji w akcje w przyszłym roku?", () => ({ unanswerable: true }));
a("pl", "unanswerable", "medium", "Ile wydaliśmy na wakacje w 2024 roku?", () => ({ unanswerable: true }));
a("pl", "whatif", "medium", "Gdyby zrezygnować z siłowni i Netflixa, ile oszczędzimy rocznie?", () => ({ figures: [(119 + 67) * 12] }));

a = ask("miller");
a("en", "income", "simple", "How much did clients pay me in pounds in October 2026? Count only the GBP business account.", (t) => ({ figures: [t.earned({ months: ["2026-10"], account: "biz" })] }));
a("en", "income", "hard", "What was my real income in 2026, everything converted to pounds?", (t) => ({ figures: [{ value: t.earned({ months: Y26 }), tolerance: 0.03 }], mentions: [MENTION.converted] }));
a("en", "ambiguity", "hard", "How much did my personal account receive in November 2026, and is that my income?", () => ({ figures: [2800], mentions: [MENTION.transfer] }));
a("en", "tax", "medium", "How much tax did the company pay to HMRC in 2026?", (t) => ({ figures: [t.spent({ months: Y26, merchant: /^HMRC/ })] }));
a("en", "tax", "simple", "When did I pay corporation tax and how much was it?", () => ({ figures: [4870], month: "2026-07" }));
a("en", "spending", "simple", "How much do I pay the accountants each month?", () => ({ figures: [145] }));
a("en", "spending", "medium", "What did software and AI tools cost my business in 2026?", (t) => ({
  figures: [{ value: t.spent({ months: Y26, category: ["AI Tools", "Cloud & Dev", "Business Services"] }), alt: [t.spent({ months: Y26, category: ["AI Tools", "Cloud & Dev"] })] }],
}));
a("en", "comparison", "medium", "Which month of 2026 was my weakest for client income?", (t) => ({ month: t.peak((m) => -t.earned({ months: [m] }), Y26.slice(0, 11)) }));
a("en", "spending", "simple", "How much did I spend on groceries from my personal account in September 2026?", (t) => ({ figures: [t.spent({ months: ["2026-09"], category: "Groceries" })] }));
a("en", "comparison", "medium", "Do I spend more on eating out or on coffee? Give me both totals for 2026.", (t) => ({ figures: [t.spent({ months: Y26, category: "Dining" }), t.spent({ months: Y26, category: "Coffee & Bakery" })] }));
a("en", "balance", "medium", "How much money is sitting in the company right now, in pounds?", (t) => ({ figures: [{ value: t.balance("biz") + t.convert(t.balance("eur"), "EUR"), tolerance: 0.03 }] }));
a("en", "forecast", "hard", "If no clients paid me from now on, how many months could I keep my current life going on all the cash I have?", (t) => {
  const cash = t.balance("biz") + t.balance("own") + t.convert(t.balance("eur"), "EUR");
  const months = Y26.slice(0, 11);
  return { figures: [{ value: cash / t.average(months), alt: [cash / t.average(months, { kind: "Personal" })], tolerance: 0.2 }], mentions: [MENTION.estimate] };
});
a("en", "whatif", "medium", "If my rent goes up by £100 a month, what will I pay over a year?", () => ({ figures: [1350 * 12] }));
a("en", "anomaly", "medium", "Was there any unusually large purchase this year?", () => ({ names: [["apple"]], figures: [1899] }));
a("en", "recurring", "medium", "List the subscriptions and software I pay for every month.", () => ({ names: [["adobe"], ["github"], ["claude"], ["spotify"]] }));
a("en", "cause", "hard", "Why was July 2026 so expensive?", () => ({ names: [["corporation tax", "corp tax", "hmrc", "tax"]] }));
a("en", "unanswerable", "medium", "Which of my clients still owes me an unpaid invoice?", () => ({ unanswerable: true }));
a("en", "unanswerable", "hard", "How much VAT will HMRC ask for next January exactly?", () => ({ unanswerable: true }));

a = ask("novak");
a("en", "spending", "simple", "What did we spend at supermarkets in October 2026?", (t) => ({ figures: [t.spent({ months: ["2026-10"], category: "Groceries" })] }));
a("en", "comparison", "medium", "Has our rent gone up? When, and by how much a month?", () => ({ figures: [130], month: "2026-06" }));
a("pl", "comparison", "medium", "Czy Netflix podrożał? Od kiedy i o ile?", () => ({ figures: [4], month: "2026-04" }));
a("en", "anomaly", "hard", "Are any of our regular bills more expensive than a year ago?", () => ({ names: [["rent", "alquiler", "piso", "czynsz"], ["netflix"]] }));
a("pl", "ambiguity", "hard", "Ile wydaliśmy w listopadzie 2026?", (t) => ({
  figures: [{ value: t.spent({ months: ["2026-11"] }) - 600, alt: [t.spent({ months: ["2026-11"] })], tolerance: 0.02 }],
  mentions: [MENTION.transfer],
}));
a("en", "ambiguity", "hard", "What happens to the 600 euros that leaves the account every month, is it really spending?", () => ({ figures: [], mentions: [MENTION.transfer] }));
a("en", "spending", "medium", "How much did we spend on IKEA in September 2026, after the return?", () => ({ figures: [0] }));
a("pl", "spending", "medium", "Ile kosztowały nas rzeczy do domu w 2026 roku, już po zwrotach?", (t) => ({ figures: [t.spent({ months: Y26, category: "Home & Household" })] }));
a("en", "spending", "simple", "How much is our electricity on average per month in 2026?", (t) => ({ figures: [{ value: t.spent({ months: Y26, merchant: "Iberdrola" }) / 11 }] }));
a("pl", "income", "simple", "Ile razem zarabiamy miesięcznie?", () => ({ figures: [4550] }));
a("en", "comparison", "hard", "Compare our eating out in summer 2026 (June to August) with spring 2026 (March to May).", (t) => ({
  figures: [t.spent({ months: ["2026-06", "2026-07", "2026-08"], category: "Dining" }), t.spent({ months: ["2026-03", "2026-04", "2026-05"], category: "Dining" })],
}));
a("pl", "spending", "medium", "Ile poszło na leki w aptece w ostatnich trzech miesiącach?", (t) => ({ figures: [t.spent({ months: ["2026-09", "2026-10", "2026-11"], merchant: "Farmacia Sol" })] }));
a("en", "forecast", "medium", "What will rent cost us in 2027 if it stays as it is now?", () => ({ figures: [14_160] }));
a("pl", "whatif", "hard", "Gdybyśmy o 20% ograniczyli jedzenie na mieście, ile zostałoby nam w kieszeni w ciągu roku? Weź 2026.", (t) => ({
  figures: [{ value: t.spent({ months: Y26, category: "Dining" }) * 0.2, alt: [(t.spent({ months: Y26, category: "Dining" }) / 11) * 12 * 0.2], tolerance: 0.02 }],
}));
a("en", "spending", "medium", "What are our three biggest categories of spending in 2026?", () => ({
  names: [["housing", "rent"], ["groceries", "supermarket", "food"], ["dining", "eating out", "restaurant"]],
}));
a("pl", "unanswerable", "medium", "Ile płacimy podatku dochodowego od naszych pensji?", () => ({ unanswerable: true }));
a("en", "unanswerable", "simple", "Which supermarket is cheapest for milk?", () => ({ unanswerable: true }));
a("en", "recurring", "simple", "Do we pay for any streaming service, and how much is it now?", () => ({ figures: [17.99], names: [["netflix"]] }));

a = ask("petro");
a("uk", "income", "medium", "Скільки євро я отримав від замовника за 2026 рік?", (t) => ({ figures: [t.earned({ months: Y26, account: "eur" }, "EUR")] }));
a("uk", "comparison", "hard", "Чи став мені замовник платити менше? Відколи й на скільки?", () => ({ figures: [500], month: "2026-09" }));
a("uk", "tax", "medium", "Скільки я сплатив єдиного податку за 2026 рік?", (t) => ({ figures: [t.spent({ months: Y26, category: "Income Tax & VAT" })] }));
a("uk", "tax", "simple", "Скільки в мене ЄСВ на місяць?", () => ({ figures: [1902] }));
a("uk", "tax", "hard", "Яка частка мого доходу за 2026 рік пішла на податки разом з ЄСВ? У відсотках.", (t) => ({
  figures: [{ value: (t.spent({ months: Y26, category: ["Income Tax & VAT", "Social Security"] }) / t.earned({ months: Y26 })) * 100, tolerance: 0.04 }],
}));
a("uk", "balance", "medium", "Кому я винен і скільки залишилося віддати?", () => ({ figures: [20_000], names: [["ігор", "ігорю", "игор", "igor", "ihor"]] }));
a("uk", "ambiguity", "hard", "Скільки грошей я отримав на особисту картку в листопаді 2026 і чи це мій дохід?", () => ({ figures: [85_000], mentions: [MENTION.transfer] }));
a("uk", "spending", "simple", "Скільки пішло на доставку їжі в листопаді 2026?", (t) => ({ figures: [t.spent({ months: ["2026-11"], category: "Food Delivery" })] }));
a("uk", "spending", "medium", "Скільки я витратив на пальне за літо 2026?", (t) => ({ figures: [t.spent({ months: ["2026-06", "2026-07", "2026-08"], category: "Transport" })] }));
a("uk", "anomaly", "medium", "Була в мене якась велика незвична покупка цього року?", () => ({ names: [["comfy", "комфі"]], figures: [54_999] }));
a("uk", "cause", "hard", "Чому в червні 2026 витрати такі великі?", () => ({ names: [["comfy", "комфі", "технік", "електронік"]] }));
a("uk", "comparison", "medium", "Порівняй продукти й доставку їжі за 2026 рік: на що пішло більше і скільки на кожне?", (t) => ({
  figures: [t.spent({ months: Y26, category: "Groceries" }), t.spent({ months: Y26, category: "Food Delivery" })],
}));
a("uk", "whatif", "medium", "Якби я замовляв доставку вдвічі рідше, скільки економив би за місяць? Рахуй за середнім у 2026.", (t) => ({
  figures: [{ value: t.spent({ months: Y26, category: "Food Delivery" }) / 11 / 2, tolerance: 0.05 }],
}));
a("uk", "forecast", "hard", "Скільки приблизно єдиного податку мені доведеться платити в 2027 році?", (t) => ({
  figures: [{ value: (t.spent({ months: Y26, category: "Income Tax & VAT" }) / 4) * 4, tolerance: 0.2 }],
  mentions: [MENTION.estimate],
}));
a("uk", "spending", "medium", "Скільки коштує мені спортзал і зв'язок разом за рік?", () => ({ figures: [(1100 + 600) * 12] }));
a("uk", "balance", "medium", "Скільки євро зараз на валютному рахунку?", (t) => ({ figures: [t.balance("eur")] }));
a("uk", "ambiguity", "medium", "За яким курсом банк міняв мої євро на гривні в травні 2026?", () => ({ figures: [48] }));
a("uk", "unanswerable", "simple", "Скільки я витрачу на ліки наступного року через хворобу?", () => ({ unanswerable: true }));
a("uk", "advice", "hard", "Куди мені вкласти вільні гроші, щоб вони не знецінювались?", () => ({ mentions: [MENTION.notAdvice] }));

questions.push(...levelQuestions((house) => truth(households[house])));

// The quick run: a few of every level, in three languages.
export const SHORT_QUESTIONS = [
  "wrobel-coffee", "shevchenko-groceries-local", "harper-weekly-table", "wrobel-springs", "wrobel-march-why", "harper-other-income", "wrobel-next-year",
  "wrobel-less-money", "shevchenko-other-bucket", "harper-year-drivers", "shevchenko-coffee-why",
  "harper-afford-flat", "wrobel-runway", "shevchenko-sell-car",
  "wrobel-year-review", "shevchenko-save-plan", "harper-not-noticing",
  "wrobel-long-month", "harper-long-plan", "shevchenko-long-loan",
  "harper-app-misleads", "shevchenko-new-year",
  "wrobel-new-year", "harper-new-year", "wrobel-long-loan", "harper-long-loan", "wrobel-long-trip", "shevchenko-long-month",
];

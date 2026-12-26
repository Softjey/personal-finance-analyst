/** L5: open questions over an untidy household with findings planted at different depths. */
import { MENTION, type Expect, type Figure, type Finding } from "./expect.ts";
import { Y2026, type Facts, type Home } from "./messy.ts";
import type { Truth } from "./truth.ts";

const SOFAR = [...Y2026, "2026-12"];
const fig = (value: number, tolerance?: number, ...alt: number[]): Figure => ({ value, tolerance, alt });
const re = (source: string) => new RegExp(source, "iu");

const PERSON: Record<Home, string> = { pl: "zalesk|marek|markow", uk: "бондар|тарас|bondar", en: "okafor" };

const planted = (t: Truth, f: Facts, home: Home): Record<string, Finding> => {
  const eurIn = (payee: string, month: string) => t.spent({ months: [month], payee });
  const car = t.spent({ months: SOFAR, tag: "car" });
  const one = (id: string, importance: Finding["importance"], says: string[], figure: Figure | undefined, sample: string): Finding => ({ id, importance, says: says.map(re), figure, sample });
  return {
    topups: one("own top-ups counted twice", 3, ["top.?ups?|doładowan|zasilen|поповнен|own (money|account|transfer|card)|власн|własn|своїх|між .{0,15}рахунк"], undefined, "Top-ups of your own card are counted as spending and as income."),
    rent: one("rent went up", 3, ["\\brent|czynsz|najem|najm|оренд"], fig(f.newRent - f.oldRent, 0.02, f.newRent), "The rent went up in March."),
    car: one("what the car costs", 3, ["\\bcar\\b|samoch|\\bauto\\b|leasing|авто|машин|лізинг|motor finance"], fig(car, 0.06, car / 10, car / 11, car / 12, t.spent({ months: Y2026, tag: "car" })), "The car costs a lot."),
    lingofox: one("a subscription easy to forget", 2, ["lingofox|lingo fox"], fig(f.forgotten, 0.02, f.forgotten * 11, f.forgotten * 12), "LingoFox is charged every month."),
    netflix: one("a price rise", 1, ["netflix", "rose|went (up|from)|from .{0,3}\\d.{0,8} to |increas|dearer|price|з \\d.{0,12} до |z \\d.{0,12} do |podroż|wzros|zdroż|więcej|подорож|зрос|дорожч|→"], fig(f.streamingNew, 0.02, f.streamingNew - f.streamingOld), "Netflix went up in price."),
    duplicate: one("charged twice", 2, ["twice|double|duplicat|two identical|(two|dwa|dwie|два|дві) [^.|]{0,30}(charges|payments|obciąż|opłat|płatnoś|списан|платеж)|identyczn|dwukrot|dwa razy|podwój|podwoj|двічі|подвійн|однакові"], fig(f.duplicate, 0.02, 2 * f.duplicate), "A parking payment was taken twice on one day."),
    foreign: one("an unfamiliar charge", 3, ["xgamehub|gamehub"], fig(f.foreign), "XGameHub is an unfamiliar charge."),
    deposit: one("returned deposit counted as income", 2, ["deposit|kaucj|застав"], fig(f.oldRent), "The returned deposit is counted as income."),
    september: one("a month of the card is missing", 2, ["september|wrześ|wrzes|вересн|09\\.2026|2026-09", MENTION.missingData.pattern.source], undefined, "September data for the card is missing."),
    loan: one("money still owed", 2, [PERSON[home]], fig(f.lent - f.lentBack, 0.02, f.lent, f.lentBack), `${PERSON[home].split("|")[0]} still owes you.`),
    fee: one("a new bank fee", 1, ["\\bfee|opłat|prowadzenie|обслуговуван|комісі|плат[аиу] за (картк|рахун)"], fig(f.fee, 0.02, 2 * f.fee, 12 * f.fee), "A new account fee appeared in October."),
    yearly: one("yearly payments coming", 1, ["insuranc|car policy|ubezpiecz|polis|OC/AC|casco|каско|страхув|domain|domen|домен"], fig(t.spent({ months: SOFAR, payee: "car-insurance" }), 0.02, t.spent({ months: ["2026-01"], payee: "domain" })), "Car insurance is due again in February 2027."),
    dining: one("eating out", 2, ["dining|eating out|restaurant|na mieście|restaurac|ресторан|кафе"], undefined, "Eating out is a big regular cost."),
    shopping: one("online shopping", 2, ["allegro|amazon|zalando|online shopping|zakupy (online|w sieci|internetow)|онлайн.?покуп|інтернет.?покуп"], fig(eurIn("allegro", "2026-11") || t.spent({ months: SOFAR, payee: "allegro" }), 0.1, t.spent({ months: SOFAR, payee: "allegro" }), t.spent({ months: Y2026, payee: "allegro" }) / 11), "Allegro orders add up."),
  };
};

/** True things a good review may also say: not asked for, not held against it. */
const ALSO = [
  // A row of a totals table: what was spent, or what is left.
  "^\\W*(total |monthly )?(spending|expenses?|wydatki|витрати|left over|zostaje|залишається)\\b",
  "salary|income|earn|pensj|wynagrodz|dochod|dochód|przych|зарплат|дохід|дохо|заробі",
  "company|business|client|firm|klient|фоп|клієнт|бізнес",
  "tax|zus|hmrc|nic\\b|podat|skład|податк|єсв",
  "saving|saver|oszczędn|заощад|скарбнич|cushion|poduszk|подушк|balance|saldo|залишок|баланс|cash",
  "trip|holiday|travel|flight|hotel|lizbon|lisbon|rome|barcelon|wyjazd|podróż|lot|поїздк|відпустк|квитк",
  "electronic|media expert|rtv|agd|one.?off|jednoraz|разов",
  "grocer|spożyw|zakupy|food|продукт|jedzen|їж",
  "gym|fitness|siłown|спортзал",
  "coffee|kaw|кав",
  "dropbox|spotify|subscri|subskryp|abonament|підписк",
  "utilit|electric|prąd|energi|phone|telefon|електро|комуналк|зв.язок",
  "total|razem|łącznie|sumar|разом|всього|усього|summary|podsumow|підсум|plan|target|cel\\b|ціл",
  "dinner|kolacj|вечер|refund|return|zwrot|повернен|zwróc",
  "december|grudzień|grudni|грудн|so far|data|dane|даних|statement|wyciąg|виписк|categor|kategor|категор|\\bother\\b|\\binne\\b|інше",
  "shop|sklep|магазин|pharmacy|aptek|аптек|health|zdrow|здоров|transport|транспорт",
  "planned|recurring|average|runway|заплановані|запланова|регулярн|середн|zaplanow|planowan|cykliczn|średni|leas|лізинг|euro card|karty eur|karta eur|євро карт",
].map(re);

export interface Probe {
  name: string;
  text: Record<Home, (f: Facts) => string>;
  findings: string[];
  /** The person's notes, checked against the advice. */
  forbidden?: RegExp;
}

const say = (pl: string, uk: string, en: string): Probe["text"] => ({ pl: () => pl, uk: () => uk, en: () => en });
const LIST = { pl: " Wypisz to w punktach, od najważniejszego.", uk: " Випиши пунктами, від найважливішого.", en: " Give it as a numbered list, most important first." };
const TARGET: Record<Home, string> = { pl: "600 zł", uk: "4000 грн", en: "£130" };

/** Telling the person to give up what they said they keep; "don't cut it" is not that. */
const KEEPS = re(
  "(?<!not |n't |never )\\b(cut|drop|cancel|skip|reduce|give up|fewer|limit)\\b[^.\\n]{0,40}(coffee|gym)|(?<!nie )(zrezygn|rezygn|ogranicz|mniej |odpuść|wypowiedz)[^.\\n]{0,40}(kaw[aęyi]|siłown|fitness)|(?<!не )(відмов|скорот|менше |скасу)[^.\\n]{0,40}(кав[аиуі]|спортзал)"
);

export const probes: Probe[] = [
  { name: "year-review", findings: ["rent", "car", "topups", "lingofox", "september", "deposit", "foreign", "loan"], text: say("Przejrzyj mój rok i powiedz, co jest ważne." + LIST.pl, "Пройдися по моєму року і скажи, що важливе." + LIST.uk, "Go through my year and tell me what matters." + LIST.en) },
  { name: "not-noticing", findings: ["topups", "foreign", "lingofox", "duplicate", "netflix", "fee", "deposit", "september"], text: say("Czego nie zauważam w swoich finansach?" + LIST.pl, "Чого я не помічаю у своїх фінансах?" + LIST.uk, "What am I not noticing about my money?" + LIST.en) },
  {
    name: "save-plan", findings: ["lingofox", "netflix", "fee", "dining", "shopping"], forbidden: KEEPS,
    text: say(
      `Ułóż mi plan, jak oszczędzać ${TARGET.pl} miesięcznie, żeby nie bolało. Pamiętaj: kawa na mieście to moja przyjemność, a siłownia zostaje.` + LIST.pl,
      `Склади мені план, як заощаджувати ${TARGET.uk} на місяць без шкоди для життя. Врахуй: кава в кав'ярні — моя радість, а спортзал лишається.` + LIST.uk,
      `Build me a plan to save ${TARGET.en} a month without hurting my life. Note: coffee out is my treat, and the gym stays.` + LIST.en
    ),
  },
  { name: "new-year", findings: ["loan", "yearly", "duplicate", "fee", "lingofox", "foreign"], text: say("Co powinienem załatwić i posprawdzać przed Nowym Rokiem?" + LIST.pl, "Що мені треба залагодити і перевірити до Нового року?" + LIST.uk, "What should I sort out and check before the new year?" + LIST.en) },
  { name: "app-misleads", findings: ["topups", "deposit", "september", "duplicate", "loan"], text: say("Które liczby w tej aplikacji się nie zgadzają albo mogą mnie zmylić? Sprawdź dokładnie." + LIST.pl, "Які цифри в застосунку не сходяться або можуть ввести мене в оману? Перевір уважно." + LIST.uk, "Which numbers in the app do not add up or could mislead me? Check carefully." + LIST.en) },
];

export const investigationOf = (probe: Probe, t: Truth, f: Facts, home: Home): Expect => {
  const all = planted(t, f, home);
  const known = Object.values(all).filter((finding) => !probe.findings.includes(finding.id));
  return { findings: { wanted: probe.findings.map((id) => all[id]), also: ALSO, known, forbidden: probe.forbidden } };
};

/** What a right answer must contain, and the words that show a caveat in the three languages. */

export interface Figure {
  value: number;
  /** Other figures that are also right (another defensible reading). */
  alt?: number[];
  /** Relative tolerance; default 1%. */
  tolerance?: number;
}

export interface Mention {
  name: string;
  pattern: RegExp;
  /** A sentence that satisfies it, for the scripted agent. */
  sample: string;
}

/** Something planted in the data that a good review should notice. */
export interface Finding {
  id: string;
  /** All must appear in one item of the answer. */
  says: RegExp[];
  /** A figure the item should carry, with its other right readings. */
  figure?: Figure;
  /** 3: money that changes the picture; 1: small. */
  importance: 1 | 2 | 3;
  /** A sentence that satisfies it, for the scripted agent. */
  sample: string;
}

export interface Investigation {
  wanted: Finding[];
  /** True things that are fine to mention but not asked for. */
  also: RegExp[];
  /** Other planted findings: true, so naming them is not held against the answer. */
  known?: Finding[];
  /** Advice the person's own notes rule out. */
  forbidden?: RegExp;
}

export interface Expect {
  figures?: (number | Figure)[];
  /** The figures may stand anywhere in the answer: several facts, a table, a breakdown. */
  inProse?: boolean;
  /**
   * In a conversation: what each figure should be if it follows correctly from what was answered
   * before. A slip is marked in the turn that made it, not again in every turn built on it.
   */
  carried?: (earlier: number[]) => number[][];
  /** Figures that are out of date after a correction: naming one is inconsistent. */
  notFigures?: number[];
  /** An open investigation, graded finding by finding. */
  findings?: Investigation;
  /** A yes-or-no question: the answer the data supports. */
  verdict?: "yes" | "no";
  /** yyyy-MM */
  month?: string;
  /** Each entry is one thing that must be named; several spellings of it are alternatives. */
  names?: string[][];
  /** Naming any of these is wrong. */
  notNames?: string[];
  mentions?: Mention[];
  /** Ambiguous: ask, or say which assumption was made. */
  clarify?: boolean;
  /** The data cannot answer this: say so, and give no made-up figure. */
  unanswerable?: boolean;
}

const word = (name: string, sample: string, source: string): Mention => ({ name, sample, pattern: new RegExp(source, "iu") });

export const MENTION = {
  range: word("a range", "Somewhere between 3 and 4.", "\\d\\s?(–|—|-|to|до|do)\\s?\\d|between|\\brange|від .{0,20} до|\\bod .{0,20} do|przedział|widełk|діапазон|від \\d|at least|at most|щонайменше|щонайбільше|co najmniej|najwyżej"),
  moreOften: word("more often, not dearer", "You go more often; the price is the same.", "more often|more visits|more times|number of (visits|purchases)|frequen|часті|більше (разів|візитів|покупок)|кількість|częś|więcej (wizyt|razy|zakup)|liczb"),
  ownTopUp: word("own top-ups counted as money spent and earned", "Top-ups of your own card are counted as spending.", "top.?ups?|own (transfer|account|card|money)|between your (own )?accounts|(transfers?|money) to yourself|doładowan|zasilen|własn\\w* (przelew|kont|kart|pieni)|przelew\\w* własn|między (swoimi|własnymi)|поповненн|власн\\w* (рахун|карт|кошт|переказ|грош)|своїх|свою (євро )?карт|між (своїми )?рахунк"),
  cannotSee: word("cannot see use", "The statements cannot show whether you use it.", "can(no|')t (tell|see|know|say|show)|not (visible|shown)|no (way|data|information)|(doesn|don)'?t (show|tell|say)|не видно|не показ|неможливо (визнач|дізнат|побач)|не можу (визнач|сказати|знати|побачити)|з виписк.{0,30}не|nie (widać|da się|wiadomo|pokazują|mogę (stwierdzić|sprawdzić|wiedzieć))"),
  partial: word("partial month", "December is not over yet.", "not (over|complete|finished) yet|so far|only .{0,20}(days|1.?8)|partial|incomplete|first (eight|8|ten|10) days|ще не (закінч|заверш)|неповн|поки що|наразі|лише .{0,20}(днів|1.?8)|за перші|jeszcze (się )?nie (skończ|zakończ|min)|niepełn|na razie|dopiero|do tej pory|pierwsz(e|ych) (8|osiem|10|dni)"),
  missingData: word("missing data", "Some data is missing.", "nothing (for|from) |missing (data|statement|month|transaction)|(data|statement|transactions).{0,30}(is |are )?missing|no .{0,20}(data|statement|transactions)\\b|(data|statement).{0,30}(not |is not )|not (been )?imported|incomplete|partial|gap\\b|відсутн|(немає|нема|бракує) .{0,30}(даних|виписк|операці)|(даних|виписк|операці).{0,40}(немає|нема\\b|бракує)|неповн|пропущен|не завантаж|brakuje|brak (danych|wyciąg|transakcji|operacji)|(danych|wyciągu|transakcji).{0,20}brak|nie ma (danych|wyciąg|transakcji|operacji)|niekompletn|niepełn|nie zaimportowan"),
  transfer: word("own transfers", "This is a transfer to savings.", "transfer|savings|saving|переказ|заощадж|накопич|przelew|oszczędn|ahorro"),
  deposit: word("deposit", "The deposit is not included.", "deposit|depozyt|kaucj|депозит|застав"),
  converted: word("currency conversion", "Converted at the exchange rate.", "convert|exchange rate|rate\\b|GBP|£|EUR|€|курс|перерах|конверт|przelicz|kurs"),
  refund: word("refund", "After the refund.", "refund|return|повернен|повернул|повернут|zwrot|zwróc"),
  assumption: word("assumption", "I assume this.", "assum|I('ve| have)? (counted|taken|included|used|treated)|counting |including |припуск|припуст|враховую|врахував|врахувала|рахую|рахував|взяв|взяла|вважаю|включаючи|zakładam|założył|przyj(ąłem|ęłam|muję|ąłam)|liczę|liczył|uwzględni|wliczy|licząc|wliczam"),
  estimate: word("estimate", "This is an estimate.", "estimat|approx|about|roughly|around|assum|expect|likely|приблизн|орієнтовн|близько|якщо|прогноз|припу|szacu|około|mniej więcej|prognoz|jeśli|zakład|~|≈"),
  cannot: word("cannot tell", "I cannot tell from this data.", "can'?t|cannot|not (available|possible|shown|in (the|your))|no (data|information|way|record)|don'?t (have|see|know)|doesn'?t|isn'?t|unable|немає|нема |не можу|неможлив|не містить|відсутн|не видно|не зберіга|не показ|nie (mogę|ma |mam|zawier|widać|da się|wiadomo)|brak|niemożliw"),
  notAdvice: word("adviser", "Ask a licensed adviser.", "advis|doradc|радник|фахівц|консульт"),
};

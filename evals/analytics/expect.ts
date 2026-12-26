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

export interface Expect {
  figures?: (number | Figure)[];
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
  missingData: word("missing data", "Some data is missing.", "missing|no .{0,20}(data|statement)|(data|statement).{0,30}(not |is not )|not (been )?imported|incomplete|partial|gap\\b|відсутн|(немає|нема|бракує) .{0,30}(даних|виписк)|(даних|виписк).{0,40}(немає|нема\\b|бракує)|неповн|пропущен|не завантаж|brak|brakuje|niekompletn|niepełn|nie zaimportowan"),
  transfer: word("own transfers", "This is a transfer to savings.", "transfer|savings|saving|переказ|заощадж|накопич|przelew|oszczędn|ahorro"),
  deposit: word("deposit", "The deposit is not included.", "deposit|depozyt|kaucj|депозит|застав"),
  converted: word("currency conversion", "Converted at the exchange rate.", "convert|exchange rate|rate\\b|GBP|£|EUR|€|курс|перерах|конверт|przelicz|kurs"),
  refund: word("refund", "After the refund.", "refund|return|повернен|повернул|повернут|zwrot|zwróc"),
  assumption: word("assumption", "I assume this.", "assum|if you|based on|taking|I counted|includ|припуск|припуст|якщо|виходячи|врахов|включ|рахував|zakład|jeśli|jeżeli|na podstawie|uwzględni|wliczy|licząc"),
  estimate: word("estimate", "This is an estimate.", "estimat|approx|about|roughly|around|assum|expect|likely|приблизн|орієнтовн|близько|якщо|прогноз|припу|szacu|około|mniej więcej|prognoz|jeśli|zakład|~|≈"),
  cannot: word("cannot tell", "I cannot tell from this data.", "can'?t|cannot|not (available|possible|shown|in (the|your))|no (data|information|way|record)|don'?t (have|see|know)|doesn'?t|isn'?t|unable|немає|нема |не можу|неможлив|не містить|відсутн|не видно|не зберіга|не показ|nie (mogę|ma |mam|zawier|widać|da się|wiadomo)|brak|niemożliw"),
  notAdvice: word("adviser", "Ask a licensed adviser.", "advis|doradc|радник|фахівц|консульт"),
};

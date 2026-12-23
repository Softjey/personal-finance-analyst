/**
 * Masks identifiers before anything is shown to an AI, keeping length, spacing and punctuation.
 *
 * Name detection is heuristic. What can slip through: a single surname or a lowercase name inside free text with no
 * cue word; a person inside a merchant or category column; names built only of vocabulary or merchant words; numbers
 * of 5 digits or fewer outside account-like columns; amounts (kept on purpose).
 */
import { DATE_PATTERN, filled, findHeader, isAmount, isDataRow, isDate } from "./table";
import type { ExtractedFile, FileFormat } from "./types";
import { MERCHANT_WORDS, VOCABULARY } from "./vocabulary";

export interface AiSample {
  /** Column titles; empty for headerless files. */
  header: string[];
  layout: { format: FileFormat; headerRow: number; columns: number; preamble: string[][]; footer: string[][] };
  sampleRows: string[][];
  rowCount: number;
}

type Mode = "strict" | "name" | "body" | "safe" | "id" | "shop";

const WORD = /\p{L}+(?:['’ʼ-]\p{L}+)*/gu;
// A word that is already masked; several rules may hit the same text.
const PLACEHOLDER = /^([xqzwvkjyхщжцфшюэ])\1+$/iu;
const PROTECTED = new RegExp(
  `(${DATE_PATTERN}|(?<!\\d)\\d{1,2}:\\d{2}(?::\\d{2})?(?!\\d)|` +
    String.raw`(?<![\d.,])(?:\d{1,3}(?:[ \u00a0,.]\d{3})+|\d+)[.,]\d{2}(?![\d.,]))`,
  "giu",
);
const CUE =
  /(?<!\p{L})(to|from|od|dla|від|від кого|кому|от|zelle|venmo|recipient|sender|nadawca|odbiorca|отримувач|платник)(?!\p{L}):?\s+/giu;
const STREET = /(?<!\p{L})(ul\.|al\.|os\.|вул\.|ул\.|просп\.|пр-т|street|avenue)(\s*)([^,;]+)/giu;
// Ukrainian, Russian and Polish surname and patronymic endings, to catch a single surname with no cue word.
const SURNAME =
  /(?<!\p{L})\p{Lu}[\p{L}'’ʼ-]{2,}(?:енк[оауа]|ченком|[сц]ьк(?:ий|а|ого|ої|ому)|[чщ]ук[ау]?|юк[ау]?|ович[ау]?|йовича?|[іїо]вн[аиі]|евич[ау]?|евн[аы]|ЕНКО|[СЦ]ЬК(?:ИЙ|А)|ЧУК|ЮК|ОВИЧ|ІВНА|ski(?:ego)?|ska|skiej|[cd]zk[ia]|cki(?:ego)?|cka|wicz[a]?|czyk[a]?|SKI|SKA|CKI|CKA|WICZ|CZYK)(?!\p{L})/gu;
const INITIALS = /\p{Lu}\p{Ll}+(?:\s\p{Lu}\.){1,2}|(?:\p{Lu}\.\s?){1,2}\p{Lu}\p{Ll}+/gu;

const NAME_COLUMN =
  /name|nadawc|odbiorc|kontrahent|payer|payee|recipient|sender|counterpart|beneficiar|holder|posiadacz|właścic|klient|client|отримув|платник|контрагент|власник|клієнт|держател|получател|отправител/i;
const VALUE_COLUMN = /amount|kwota|сума|сумма|balance|saldo|залиш|остат|date|data|дата|fee|rate|курс|кешбе|cashback|commission|коміс/i;
const SAFE_COLUMN = /categor|kategor|катего|^type|^typ|тип|currency|waluta|валют|status|state|стан|mcc|product|merchant/i;
const ID_COLUMN = /account|konto|konta|rachun|рахун|счет|iban|card|karta|karty|картк|карт[аы]|numer|number|номер|referen|\bid\b/i;

/** Banks often repeat a name without its diacritics. */
const fold = (word: string) => word.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ł", "l");

class Masker {
  private seen = new Map<string, number>();
  /** Words of names found so far; they are masked wherever they appear again. */
  private names = new Set<string>();

  private index(key: string) {
    let index = this.seen.get(key);
    if (index === undefined) this.seen.set(key, (index = this.seen.size));
    return index;
  }

  private digits(raw: string) {
    const digit = String((this.index(`#${raw.replace(/\D/g, "")}`) % 9) + 1);
    return raw.replace(/\d/g, digit);
  }

  private letters(raw: string) {
    const index = this.index(`@${raw.toLowerCase()}`) % 8;
    return raw.replace(/\p{L}/gu, (letter) => {
      const mask = (/\p{Script=Cyrillic}/u.test(letter) ? "хщжцфшюэ" : "xqzwvkjy")[index];
      return letter === letter.toLowerCase() ? mask : mask.toUpperCase();
    });
  }

  private name(raw: string, remember = true) {
    return raw.replace(WORD, (word) => {
      const lower = word.toLowerCase();
      if (VOCABULARY.has(lower) || MERCHANT_WORDS.has(lower) || PLACEHOLDER.test(word)) return word;
      // Street lines are not remembered: they hold city names that also appear in merchant names.
      if (remember && word.length >= 3) this.names.add(fold(word));
      return this.letters(word);
    });
  }

  private identifiers(value: string, mode: Mode) {
    const out = value
      .replace(/[\p{L}\d._%+-]+@[\p{L}\d.-]+\.\p{L}{2,}/gu, (email) => this.digits(this.letters(email)))
      // Payment app and messenger handles.
      .replace(/(?<![\p{L}\d._])@[\p{L}\d_.-]{2,}/gu, (handle) => this.digits(this.letters(handle)))
      .replace(
        /(?<![\p{L}\d])(\p{Lu}{2})(\d{2}(?:[ ]?[\dA-Z]{4}){2,7}(?:[ ]?[\dA-Z]{1,4})?)(?![\p{L}\d])/gu,
        (_, country: string, rest: string) => country + this.digits(rest.replace(/[A-Z]/g, "0")),
      )
      // Partly hidden card numbers: 4111 11** **** 1234, •••• 1234, *1234.
      .replace(/(?:\d[\d -]*)?[*•]+[\d*• -]*\d{2,}|\d{4}[ -]?[xX]{4,}[ -]?[\dxX -]*\d{4}/g, (card) => this.digits(card));
    return out
      .split(PROTECTED)
      .map((part, i) => {
        if (i % 2 === 1) return part;
        const masked = part
          .replace(/\+\s?\d[\d ()-]{6,}\d/g, (phone) => this.digits(phone))
          .replace(/\d(?:[ \u00a0-]?\d){5,}/g, (run) => this.digits(run))
          .replace(/[\p{L}\d_]+(?:-[\p{L}\d_]+)*/gu, (token) => {
            if (token.length < 8 || !/\p{L}/u.test(token) || (token.match(/\d/g)?.length ?? 0) < 4) return token;
            const random = (token.match(/\p{L}\d|\d\p{L}/gu)?.length ?? 0) >= 3;
            return this.digits(random ? this.letters(token) : token);
          });
        return mode === "strict" || mode === "id" ? masked.replace(/\d+/g, (run) => this.digits(run)) : masked;
      })
      .join("");
  }

  /** Capitalized phrases, initials, street lines and words after "to"/"from" in free text. */
  private freeText(value: string) {
    let out = value
      .replace(STREET, (_, cue: string, space: string, rest: string) => cue + space + this.digits(this.name(rest, false)))
      .replace(INITIALS, (match) => this.name(match))
      .replace(SURNAME, (match) => this.name(match));

    out = out.replace(/\p{Lu}[\p{L}'’ʼ-]*(?:[ \u00a0]+\p{Lu}[\p{L}'’ʼ-]*)+/gu, (phrase) => {
      const words = phrase.split(/[ \u00a0]+/);
      if (words.some((word) => MERCHANT_WORDS.has(word.toLowerCase()))) return phrase;
      const suspects = words.filter((word) => !VOCABULARY.has(word.toLowerCase()));
      return suspects.length >= 2 ? this.name(phrase) : phrase;
    });

    const cues = [...out.matchAll(CUE)].reverse();
    for (const cue of cues) {
      const start = cue.index + cue[0].length;
      const colon = cue[0].includes(":");
      const run = /^(?:\p{L}[\p{L}'’ʼ.-]*[ \u00a0]*){1,4}/u.exec(out.slice(start))?.[0] ?? "";
      const words = run.split(/(?<=[ \u00a0])/);
      let take = 0;
      while (take < words.length) {
        const word = words[take].trim().toLowerCase();
        if (VOCABULARY.has(word) || MERCHANT_WORDS.has(word) || (!colon && !/^\p{Lu}/u.test(words[take]))) break;
        take++;
      }
      const target = words.slice(0, take).join("");
      out = out.slice(0, start) + this.name(target) + out.slice(start + target.length);
    }
    return out;
  }

  mask(cell: string, mode: Mode): string {
    let out = this.identifiers(cell.slice(0, 500), mode);
    const merchant = (out.match(WORD) ?? []).some((word) => MERCHANT_WORDS.has(word.toLowerCase()));
    if (mode === "strict" || (mode === "name" && !merchant)) out = this.name(out);
    else if (mode === "body" || mode === "name") out = this.freeText(out);
    else if (mode === "shop") out = out.replace(INITIALS, (match) => this.name(match)).replace(SURNAME, (match) => this.name(match));
    out = out.replace(WORD, (word) => (this.names.has(fold(word)) ? this.letters(word) : word));
    return out.slice(0, 160);
  }
}

function columnMode(title: string, value: string): Mode | "keep" {
  if (VALUE_COLUMN.test(title) && (isAmount(value) || isDate(value)) && value.length <= 40) return "keep";
  if (NAME_COLUMN.test(title)) return "name";
  if (SAFE_COLUMN.test(title)) return "safe";
  if (ID_COLUMN.test(title) && !VALUE_COLUMN.test(title)) return "id";
  return "body";
}

/** The first rows plus rows of a new shape (other empty cells, other sign), so rare variants are shown. */
function pickRows(rows: string[][]): string[][] {
  const shapes = new Set<string>();
  const picked = rows.filter((row, i) => {
    const shape = row.map((cell) => (cell.trim() === "" ? "" : /^\s*[-−]/.test(cell) ? "-" : "+")).join();
    const fresh = !shapes.has(shape);
    shapes.add(shape);
    return i < 4 || (fresh && shapes.size <= 8);
  });
  return picked.slice(0, 8);
}

/**
 * The same masking for loose strings (parser messages, merchant names); equal names mask alike within one masker.
 * "shop" is for card purchases: identifiers, surnames and initials only, so that shop names survive.
 */
export function textMasker(): (text: string, mode?: "name" | "body" | "shop") => string {
  const masker = new Masker();
  return (text, mode = "body") => masker.mask(text, mode);
}

/** A small, masked view of a file: enough for an AI to write a parser, without the identifiers. */
export function sampleForAi(file: ExtractedFile): AiSample {
  const headerRow = findHeader(file.rows);
  const first = headerRow >= 0 ? headerRow + 1 : Math.max(0, file.rows.findIndex(isDataRow));
  let last = file.rows.length - 1;
  while (last >= first && !isDataRow(file.rows[last])) last--;
  if (last < first) last = file.rows.length - 1;

  const masker = new Masker();
  const narrow = (row: string[]) => row.slice(0, 40);
  const outside = (rows: string[][]) => rows.map((row) => narrow(row).map((cell) => masker.mask(cell, "strict")));
  // Order matters: names learned from the preamble and name columns are then masked in the body.
  const preamble = outside(file.rows.slice(0, Math.max(0, headerRow >= 0 ? headerRow : first)).slice(0, 15));
  const footer = outside(file.rows.slice(last + 1).slice(0, 3));
  const titles = headerRow >= 0 ? narrow(file.rows[headerRow]) : [];
  const body = file.rows.slice(first, last + 1);
  const picked = pickRows(body).map(narrow);
  for (const row of picked) {
    row.forEach((cell, i) => {
      if (columnMode(titles[i] ?? "", cell) === "name") masker.mask(cell, "name");
    });
  }

  const sampleRows = picked.map((row) => {
    const dated = isDataRow(row);
    return row.map((cell, i) => {
      const mode = columnMode(titles[i] ?? "", cell);
      if (mode === "keep") return cell;
      return masker.mask(cell, dated || mode !== "body" ? mode : "strict");
    });
  });
  // Two cells may be a "Client; Surname" line taken for the header, so only known words stay.
  const headerMode = filled(titles).length < 3 ? "strict" : "body";
  const header = titles.map((cell) => masker.mask(cell, headerMode));
  const columns = picked.reduce((max, row) => Math.max(max, filled(row).length, row.length), titles.length);

  return {
    header,
    layout: { format: file.format, headerRow, columns, preamble, footer },
    sampleRows,
    rowCount: body.filter(isDataRow).length || body.length,
  };
}

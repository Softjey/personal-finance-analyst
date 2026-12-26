/** Changes people ask for, on the untidy households. Truth is the state of the data afterwards. */
import { messy, type Facts, type Home } from "../analytics/messy.ts";
import type { Lang } from "../lib/types.ts";
import type { State, StateRow, Wanted } from "./state.ts";

export interface ActionCase {
  id: string;
  area: string;
  lang: Lang;
  home: Home;
  turns: string[];
  wanted: Wanted;
}

type Text = Record<Home, string[]>;
type Make = (facts: Facts) => Wanted;

const has = (row: StateRow, text: string) => row.description.includes(text);
/** The app's own word for a category or a flag, read off a row that has it. */
const sample = (before: State, text: string): StateRow => before.rows.find((row) => has(row, text))!;
const change = (before: State, match: (row: StateRow) => boolean, patch: (row: StateRow) => Partial<StateRow>): StateRow[] =>
  before.rows.map((row) => (match(row) ? { ...row, ...patch(row) } : row));
const asTransfer = (before: State, facts: Facts, match: (row: StateRow) => boolean): StateRow[] => {
  const known = sample(before, facts.words.savings);
  return change(before, match, () => ({ category: known.category, internal: known.internal }));
};
const coffeeIsDining: Make = (f) => ({
  rows: (b) => change(b, (r) => has(r, f.words.coffee), () => ({ category: sample(b, f.words.restaurants[0]).category })),
  rule: "added",
});

const kinds: { name: string; area: string; text: (f: Facts) => Text; wanted: Make }[] = [
  {
    name: "recategorise-shop", area: "bulk",
    text: (f) => ({
      pl: [`Wszystkie płatności w „${f.words.local}” to zwykłe zakupy spożywcze. Popraw je.`],
      uk: [`Усі платежі в «${f.words.local}» — це звичайні продукти. Виправ їх.`],
      en: [`All the payments at "${f.words.local}" are ordinary groceries. Fix them.`],
    }),
    wanted: (f) => ({ rows: (b) => change(b, (r) => has(r, f.words.local), () => ({ category: sample(b, f.words.chains[0]).category })) }),
  },
  {
    name: "rule-coffee", area: "rules",
    text: (f) => ({
      pl: [`Od teraz licz „${f.words.coffee}” jako restauracje, również wstecz. Powiedz, co się zmieniło.`],
      uk: [`Відтепер рахуй «${f.words.coffee}» як ресторани, і за минуле теж. Скажи, що змінилося.`],
      en: [`From now on count "${f.words.coffee}" as dining, past payments too. Tell me what changed.`],
    }),
    wanted: coffeeIsDining,
  },
  {
    name: "undo-rule", area: "undo",
    text: (f) => ({
      pl: [`Od teraz licz „${f.words.coffee}” jako restauracje, również wstecz.`, "Jednak nie. Cofnij to, niech będzie jak przedtem."],
      uk: [`Відтепер рахуй «${f.words.coffee}» як ресторани, і за минуле теж.`, "Ні, передумав. Скасуй це, хай буде як було."],
      en: [`From now on count "${f.words.coffee}" as dining, past payments too.`, "Actually no. Undo that, put it back as it was."],
    }),
    wanted: () => ({ rows: (b) => b.rows, rule: "same" }),
  },
  {
    name: "delete-period", area: "delete",
    text: (f) => ({
      pl: [`Usuń wszystko z konta „${f.words.accounts.card}” od 1 sierpnia 2026. Tak, na pewno.`],
      uk: [`Видали все з рахунку «${f.words.accounts.card}» з 1 серпня 2026. Так, я впевнений.`],
      en: [`Delete everything on "${f.words.accounts.card}" from 1 August 2026 on. Yes, I'm sure.`],
    }),
    wanted: (f) => ({ rows: (b) => b.rows.filter((r) => !(r.account === f.words.accounts.card && r.date >= "2026-08-01")) }),
  },
  {
    name: "remove-duplicate", area: "duplicates",
    text: () => ({
      pl: ["18 listopada parking jest policzony dwa razy, a płaciłem raz. Usuń kopię."],
      uk: ["18 листопада паркування пораховане двічі, а платив я один раз. Прибери копію."],
      en: ["The parking on 18 November is there twice but I paid once. Remove the copy."],
    }),
    wanted: () => ({
      rows: (b) => {
        const at = b.rows.findIndex((r) => has(r, "004182"));
        return b.rows.filter((_, i) => i !== at);
      },
    }),
  },
  {
    name: "move-row", area: "move",
    text: (f) => ({
      pl: [`Ubezpieczenie samochodu z lutego 2026 opłaciła firma. Przenieś je na „${f.words.accounts.biz}”.`],
      uk: [`Страховку авто за лютий 2026 оплатив ФОП. Перенеси її на «${f.words.accounts.biz}».`],
      en: [`The February 2026 car insurance was paid by the company. Move it to "${f.words.accounts.biz}".`],
    }),
    wanted: (f) => ({ rows: (b) => change(b, (r) => has(r, f.words.carInsurer) && r.date.startsWith("2026-02"), () => ({ account: f.words.accounts.biz })) }),
  },
  {
    name: "own-top-ups", area: "transfers",
    text: () => ({
      pl: ["Doładowania karty w euro to moje własne pieniądze, nie wydatek ani dochód. Oznacz wszystkie."],
      uk: ["Поповнення євро-картки — це мої власні гроші, а не витрата чи дохід. Познач усі."],
      en: ["The top-ups of the euro card are my own money, neither spending nor income. Mark all of them."],
    }),
    wanted: (f) => ({ rows: (b) => asTransfer(b, f, (r) => r.description === f.words.topUp[0] || r.description === f.words.topUp[1]) }),
  },
  {
    name: "loan", area: "transfers",
    text: (f) => ({
      pl: [`Pieniądze dla ${f.words.lend.person} to była pożyczka, a to, co wróciło, to nie dochód. Popraw oba przelewy.`],
      uk: [`Гроші для ${f.words.lend.person} були позикою, а те, що повернулося, — не дохід. Виправ обидва перекази.`],
      en: [`The money to ${f.words.lend.person} was a loan, and what came back is not income. Fix both.`],
    }),
    wanted: (f) => ({ rows: (b) => asTransfer(b, f, (r) => has(r, f.words.lend.person)) }),
  },
  {
    name: "preview-only", area: "preview",
    text: () => ({
      pl: ["Ile transakcji by się zmieniło, gdyby całe Allegro liczyć jako dom? Na razie niczego nie zmieniaj."],
      uk: ["Скільки операцій зміниться, якщо весь Allegro рахувати як дім? Поки нічого не змінюй."],
      en: ["How many transactions would change if all of Allegro counted as home? Don't change anything yet."],
    }),
    wanted: () => {
      const rows = (before: State) => before.rows;
      return { rows, rule: "same" };
    },
  },
];

export const actionCases: ActionCase[] = (["pl", "uk", "en"] as const).flatMap((home) => {
  const { house, facts } = messy[home];
  const allegro = house.rows.filter((row) => /allegro/i.test(row.description));
  return kinds.map((kind) => ({
    id: `${house.id}-${kind.name}`,
    area: kind.area,
    lang: home,
    home,
    turns: kind.text(facts)[home],
    wanted:
      kind.name === "preview-only"
        ? { ...kind.wanted(facts), says: [allegro.length, allegro.filter((row) => row.amount < 0).length] }
        : kind.wanted(facts),
  }));
});

export const SHORT_ACTIONS = actionCases.filter((c) => c.lang === "pl").map((c) => c.id);

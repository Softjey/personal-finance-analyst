# Automation contract (categories and rules)

Data types and API the «Категорії та автоматизація» page builds on. Types live in
`src/lib/personal/types.ts` (browser safe), input schemas in `src/lib/personal/schemas.ts`.
Everything here is additive: old rules and old exports keep working.

## Rules

```ts
interface RuleConditions {            // every given key must hold; a list holds when any item does
  text?: string[]; merchant?: string[]; description?: string[]; counterparty?: string[];
  counterpartyAccount?: string[];
  accountId?: string; currency?: string; direction?: "in" | "out";
  accountKind?: "Personal" | "Business";   // new: «Тип рахунку»
  dayOfMonth?: number[];                   // new: «День місяця», 1–31
  amountMin?: number; amountMax?: number;  // inclusive, absolute amount, account currency
  dateFrom?: string; dateTo?: string;
  wholeWords?: boolean; anywhere?: boolean;
  except?: RuleException[];                // new: «Крім…», any ONE that holds stops the rule; ≤ 20
}
type RuleException = Omit<RuleConditions, "except">;  // its keys must all hold

interface RuleActions {
  category?: string;
  merchant?: string;            // rename
  transferAccountId?: string;   // own account; a `debt` account = «Борг людині» (the whole payment)
  notTransfer?: boolean;
  split?: SplitPart[];          // new: «Розділити суму», 2–10 parts
  exclude?: boolean;
  note?: string;
}

interface SplitPart {
  // exactly one of:
  percent?: number;             // > 0
  amount?: number;              // > 0, account currency, sign follows the payment
  rest?: boolean;               // what is left after the fixed amounts
  // exactly one of:
  category?: string;            // not "Internal Transfer"
  debtAccountId?: string;       // an account of type "debt" (the person)
}

interface Rule { id; enabled; conditions; actions; createdBy; createdAt; updatedAt }
```

Validation:
- `conditions` needs at least one real condition outside `except`; so does each exception.
- `split`: either all `percent` summing to 100, or `amount`s with at most one `rest`. No mixing.
- `split` cannot be combined with `category`, `transferAccountId` or `notTransfer`.
- A new debt needs its account first: `POST /api/accounts` with `type: "debt"`.

One condition of each kind per rule (several values in a text list are "or"). The editor merges two
rows of the same kind into one list.

Order: the list order is the priority, numbered from 1. Per thing changed (category / transfer /
split are one thing; name; note), the highest matching rule wins. «Не рахувати» always adds up.

## Split payments in the data

Split is computed on read. In `BankDataset.transactions` a split payment is **several rows**, one per
part, so every total, chart, query and balance is right without extra work:

```ts
interface BankTransaction {
  // …
  split?: { of: string; index: number; count: number; total: number };  // total: the whole payment
}
```

- `split.of` is the stored transaction id. The part with `index: 1` has `id === split.of`; others have
  `id === "<of>#<index>"`. All edit APIs accept either id and act on the whole payment.
- Category parts come first. A debt part has `category: "Internal Transfer"`,
  `isInternalTransfer: true`, and a mirrored row in the debt account.
- A list that wants one line per payment groups by `split.of` and shows `split.total`.
- A rule's split is **skipped** (the next rule may decide) for a row with a manual category, a linked
  transfer or money-back mark, when fixed amounts do not fit the payment, or when a debt part cannot
  apply (row marked «не переказ», the row is in that debt account, or that debt account no longer exists).
- A manual category on a split payment overrides the whole split.

## HTTP

### `GET /api/personal`
As before, plus:

```ts
{
  catalog, rules, ownAccounts, memory,
  accounts: { id, name, type, kind, currency }[],   // kind is new
  counts: Record<categoryId, number>,
  examples: Record<categoryId, string[]>,           // up to 3 most frequent merchants
  ruleStats: RuleStats[],                           // same order as `rules`
}

interface RuleStats {
  ruleId: string;
  matched: number;   // operations the conditions match (disabled rules too)
  applied: number;   // of them, where the rule does take effect («35 з 37»); 0 when disabled
  manual: number;    // kept as set by hand
  beats: RuleOverlap[];     // «Перемагає №2 · 2 операції»
  beatenBy: RuleOverlap[];  // «2 операції забрав №1»
}
interface RuleOverlap {
  ruleId: string;
  count: number;
  example: { id: string; date: string; amount: number; currency: string; merchant: string };  // for the conflict dialog
}
```

### `POST /api/personal/preview`
`{ rule: RuleInput, ruleId?: string, limit?: number /* 0–500, default 20 */ }` → `{ preview }`. Saves nothing.
`ruleId` = the rule being edited (replaced in place); without it the rule goes on top.

```ts
interface RulePreview {
  matched: number;       // conditions match
  changed: number;       // would look different («Зміниться 37 операцій»)
  manual: number;        // matched but set by hand
  splitSkipped: number;  // matched, but the split does not fit
  sample: { id, date, amount, currency, description, before: PreviewState, after: PreviewState }[];
  conflicts: { ruleId: string; count: number; wins: "this" | "other"; example: RuleOverlap["example"] }[];
}
interface PreviewState {
  category: string; internal: boolean; merchant: string; excluded: boolean;
  note?: string;
  split?: { amount: number; category: string; debtAccountId?: string }[];
}
```

«Показати операції» of a rule: call preview with the rule, its `ruleId` and `limit: 500`, and add
`matches: true` to get the matched rows (not only the changed ones) in `sample`.

### `POST /api/personal` `{ change }`
| type | body | notes |
| --- | --- | --- |
| `rules.create` | `items: {conditions, actions, enabled?}[]` | goes on top; same conditions replace |
| `rules.update` | `items: {id, conditions?, actions?, enabled?}[]` | switch = `enabled` |
| `rules.delete` | `ids` | |
| `rules.reorder` | `ids` | these first, in this order; send all for drag or swap |
| `categories.create` | `items: {name, group?, color?}[]` | no `color` → suggested one |
| `categories.update` | `items: {id, name?, group?, color?, hidden?, replacedBy?}[]` | move = `group` |
| `categories.delete` | `items: {id, moveTo: string \| null}[]` | built-in too (not the protected three); `null` = «Без категорії» |
| `groups.create` | `items: {name, color?, categories?: string[]}[]` | |
| `groups.update` | `items: {id, name?, color?, categories?}[]` | `categories` = the exact members |
| `groups.delete` | `ids` | built-in too; categories stay |
| `memory.add/update/delete`, `accounts.create/update/delete` | unchanged | |

Deleting a category moves its operations and planned payments, and rewrites rules and split parts
that named it. With `moveTo: null` the category action is dropped from rules (a rule left with no
action is deleted) and split parts go to the "Other" category. A custom category is removed; a
built-in one is hidden and can be shown again (`categories.update {hidden: false}`).

### `GET /api/personal/removal?id=<categoryId>`
For the delete dialog: `{ removal: { operations: number, rules: number, suggested: string | null } }`.
`suggested` is the busiest sibling in the group, else null («Без категорії»).

## Colours
`@/lib/personal/palette` (browser safe):
`CATEGORY_PALETTE: string[]`,
`suggestCategoryColor(catalog, group: string | null, ownId?: string): string`,
`suggestGroupColor(catalog, ownId?: string): string` — the palette colour least similar to the
siblings' colours. Own colour: any `#rrggbb`.

## MCP and chat tools
The same abilities: `save` (rules create/update/order with the new conditions and actions,
categories, groups with `categories`), `save {dry_run: true}` reports how many operations each rule
changes and which rules overlap, `delete` (rules, categories with `moveTo`, groups), and `query` with
the `rules` (matched, applied) and `rule_overlaps` tables. In tools a split part may name a debt by
the person's account name.

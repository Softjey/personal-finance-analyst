# Shared components of the redesign

Built once, for the pages to use. A page session should not need to edit anything listed here; if it
does, ask the owner of the foundation instead of editing it in two branches.

## The shell

`src/components/app-shell.tsx` (already wraps every page in `src/app/(dashboard)/layout.tsx`):
a sidebar from 1181px, a rail of icons from 901px, a header with a bottom bar below that. It draws the
navigation, the account menu (`components/shell/account-menu.tsx`), the demo banner, the footer and,
while there is no account at all, the start screen instead of a data page (not on `/accounts?add=1`).

A page renders only its own content into `<main>` (a column with `gap-4`), **including its heading**.
Sections and their paths are in `components/shell/nav.ts`.

## Components

All under `src/components/shared/`, except `ui/select.tsx`.

### PageHeader (`page-header.tsx`)

`title`, `actions?` (controls at the other end, wrapping under the title when narrow), `className?`.

```tsx
<PageHeader title={t("nav.accounts")} actions={<PeriodPicker value={period} onChange={setPeriod} />} />
```

### ResponsiveDialog (`responsive-dialog.tsx`)

A centred dialog on a computer, a sheet from the bottom on a phone. Controlled.

| Prop | |
| --- | --- |
| `open`, `onOpenChange` | |
| `title` | Names the dialog; the visible heading unless `header` is given. |
| `header?` | Drawn instead of the heading (a name and a sum). |
| `variant?` | `"dialog"` (default) or `"panel"`: a 420px panel on the right, for details. |
| `size?` | `"sm"` 440px (default), `"md"` 520px, `"lg"` 760px. |
| `onBack?` | Shows a back arrow. |
| `footer?` | Stays at the bottom; use `dialogButton` for its two buttons. |

```tsx
const operation = useOpenParam("op");
<ResponsiveDialog variant="panel" title={t("ops.detail")} open={operation.id !== null} onOpenChange={(open) => !open && operation.close()}>
  …
</ResponsiveDialog>
```

### PeriodPicker (`period-picker.tsx`)

A drop-down on a computer, a sheet on a phone; "Власний діапазон" opens its own dialog. The button says
what is chosen.

`value: PeriodValue` (`{ period, from, to }`), `onChange`, `defaultPeriod?` (what Reset goes back to),
`className?`. `usePeriodLabel(value)` gives the same text elsewhere.

```tsx
const [period, setPeriod] = usePeriodParam("this-month");
const { start, end } = periodRange(period); // lib/period.ts; a null end is open
<PeriodPicker value={period} onChange={setPeriod} defaultPeriod="this-month" />
```

### MoneyAmount (`money-amount.tsx`)

In the base currency, the amount as it is. In another one, a big "≈ X base" in whole units with the
exact amount small beside it.

`amount`, `currency`, `signed?` ("+" on income), `layout?` (`"row"` or `"stack"`), `align?`
(`"start"`, `"end"`; for stack), `mainClassName?` (size and weight of the big figure), and any `span`
prop. `useMoneyParts(amount, currency, signed)` returns `{ main, exact }` as text.

```tsx
<MoneyAmount amount={account.currentBalance} currency={account.currency} layout="stack" mainClassName="text-[22px]" />
<MoneyAmount amount={row.amount} currency={row.currency} signed layout="stack" align="end" />
```

### CategoryTree (`category-tree.tsx`)

Groups and categories, the person's own included, with search and three-way group ticks. Everything is
ticked until something is taken off. Own-account transfers are not in it (they have their own switch).

`value: Choice`, `onChange`, `unsorted?` (adds "Без категорії", id `UNSORTED = "unsorted"` from
`lib/category-tree.ts`), `className?` (for the list: give it a height to scroll in).

```tsx
const [categories, setCategories] = useChoiceParam("categories");
<CategoryTree value={categories} onChange={(next) => setCategories(next, "replace")} unsorted className="max-h-96" />
// isChosen(categories, row.category) from lib/filters.ts
```

Pass `"replace"` inside a dialog, or every tick becomes a step for Back. The pure parts (`categoryTree`,
`searchTree`, `tickOf`, `setTicks`) are in `lib/category-tree.ts`.

### AssistantActions (`assistant-actions.tsx`)

One button for every connected assistant, with its logo. With a link (Claude, Claude Code, Codex,
Cursor, ChatGPT) it opens a new chat with the text written; without one it copies the text. With none
connected: one "… через AI" button to our chat, `/chat?q=…`, which fills the message box and sends
nothing.

`verb` (`"add"` or `"change"`), `prompt` (in the person's language), `onNavigate?` (close the dialog),
`className?`. The connected assistants come from `useAccount().assistants`. `ChoiceIcon`, `ChoiceText`
and `choiceRow` draw another choice in the same look. The pure part is `assistant-choices.ts`
(`assistantChoices`, `chatHref`).

```tsx
<AssistantActions verb="change" prompt={t("ops.ask.change", { name: merchant, date })} />
```

### ActionChooser (`action-chooser.tsx`)

The dialog of "+ Add" and of tapping a thing to change it: the assistant buttons and "Вручну".

`open`, `onOpenChange`, `title`, `verb`, `prompt`, and `onManual?` or `manualHref?` (neither: no "by
hand"). With `onManual` the dialog stays open: close it yourself, or render the form in another dialog.

```tsx
<ActionChooser open={adding} onOpenChange={setAdding} title={t("accounts.add")} verb="add"
  prompt={t("accounts.ask.add")} onManual={() => { setAdding(false); form.open("new"); }} />
```

### Select (`ui/select.tsx`)

shadcn's Select: `Select`, `SelectTrigger`, `SelectValue`, `SelectContent`, `SelectGroup`,
`SelectLabel`, `SelectItem`. Use it for drop-downs on redesigned pages. Item values cannot be empty
strings.

## State in the address

Hooks in `lib/use-query-state.ts`, pure functions in `lib/query-state.ts` and `lib/period.ts`.

| Hook | Gives | History |
| --- | --- | --- |
| `useQueryOption(name, allowed, fallback)` | a tab | push |
| `useQueryText(name)` | the search box | replace |
| `usePeriodParam(fallback)` | the period | push |
| `useChoiceParam("accounts" \| "categories")` | a `Choice` | push, or what you pass |
| `useOpenParam(name)` | `{ id, open, close }` | open pushes; close goes back when nothing else changed |
| `useQueryPatch()` | several at once | push, or what you pass |

Change several parameters with one `useQueryPatch()` call, never with two setters in a row.

Parameter names. Keep these, because links from other pages use them:

| Parameter | Meaning |
| --- | --- |
| `period`, `from`, `to` | `from` and `to` only with `period=custom`; `m:yyyy-MM` is one month |
| `account` / `noaccount` | only these accounts / all but these (repeated) |
| `only` / `not` | the same for categories |
| `q` | search |
| `kind` | personal or business |
| `nointernal=0` | show own transfers |
| `tab` | the tab of a page |
| `op`, `rec`, `account-id` … | suggested names for what is open |

The default value of anything is not written.

## Words

New strings go into the page's own module, so that two branches never edit one dictionary:
`lib/i18n/accounts-page.ts` and `lib/i18n/operations-page.ts`, with Polish in `lib/i18n/pl/`. Both are
registered already. The shared ones are in `lib/i18n/shared.ts`.

## The temporary frame

`components/legacy/data-frame.tsx` draws the old heading and filter bar around pages that are not
redesigned yet, and only those pages write the old shared filters to the address
(`useLegacyFilterSync`). A redesigned page removes `<DataFrame>` from its `page.tsx`, brings its own
`PageHeader`, and reads `f.allAccounts` / `f.allTransactions` from `useFinance()` with its own filters,
not `f.filteredTransactions` and friends. When the last page has moved, delete `components/legacy/`,
`filter-bar-menus.tsx` and the address sync in `lib/use-filters.ts`.

## Who owns which files

**Accounts page session**

- `app/(dashboard)/accounts/**`, `app/api/accounts/**`
- `components/accounts-view.tsx`, `components/accounts/**`, `components/manual/account-form.tsx`
- `lib/accounts/**`, `lib/i18n/accounts-page.ts`, `lib/i18n/pl/accounts-page.ts`

**Operations page session**

- `app/(dashboard)/transactions/**`, `app/(dashboard)/recurring/**`, `app/api/operations/**`,
  `app/api/transactions/**`, `app/api/recurring/**`
- `components/transactions-view.tsx`, `components/operations/**`, `components/recurring/**`,
  `components/manual/transaction-form.tsx`, `components/legacy/recurring-link.tsx` (delete it once
  "Регулярні" is a tab; redirect `/recurring` to the tab)
- `lib/operations/**`, `lib/i18n/operations-page.ts`, `lib/i18n/pl/operations-page.ts`

**Neither edits** (stop importing what you no longer need): the shell, `components/shared/**`,
`components/legacy/data-frame.tsx`, `filter-bar-menus.tsx`, `components/manual/{client,fields,money-back,planned}.tsx`,
`lib/query-state.ts`, `lib/period.ts`, `lib/i18n/{core,shared,transactions}.ts`. A new form part that
both need goes into one branch first.

Both append to `lib/db/migrations.ts` if they need to: keep every entry when merging.

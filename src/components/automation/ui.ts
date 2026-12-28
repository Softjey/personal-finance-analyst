/** The look shared by the parts of the «Categories and automation» page and its dialogs. */
export const shadow = "shadow-[0_4px_16px_rgba(16,24,40,0.06)]";
export const panel = `min-w-0 rounded-[20px] bg-card p-0 ${shadow} border-0`;
/** A card of rows divided by hairlines. */
export const rows = "flex flex-col divide-y divide-line-soft";
/** The design's dialog: its width, corners and the space above the heading. */
const sheet = "md:rounded-[18px] md:pt-1 max-md:rounded-t-[20px] max-md:pt-2";
export const dialogSm = sheet;
export const dialog = `${sheet} md:w-[480px]`;
export const dialogWide = `${sheet} md:w-[640px]`;
export const listRow = "flex min-h-14 w-full min-w-0 items-center gap-3 py-2";
export const rowTitle = "text-sm font-semibold [overflow-wrap:anywhere]";
export const rowSub = "text-xs leading-normal text-muted-foreground [overflow-wrap:anywhere]";
export const primary = "flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] border-0 bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-default disabled:opacity-50";
export const secondary = "flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] border-0 bg-muted px-4 text-sm font-semibold text-foreground hover:bg-segment hover:brightness-95 disabled:cursor-default disabled:opacity-50";
export const quiet = "inline-flex min-h-9 cursor-pointer items-center border-0 bg-transparent px-1 text-ui text-muted-foreground hover:text-foreground max-md:min-h-11";
export const textAction = "inline-flex min-h-9 cursor-pointer items-center gap-2 border-0 bg-transparent px-0 text-ui font-semibold text-primary hover:underline max-md:min-h-11";
export const addButton = "flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-0 bg-transparent text-sm font-semibold text-primary hover:bg-brand-soft";
export const field = "w-full min-w-0 rounded-[10px] border-0 bg-muted px-3 text-sm text-foreground outline-none focus-visible:ring-3 focus-visible:ring-primary/30 min-h-11";
export const label = "text-ui font-semibold";
export const boxed = "flex flex-col gap-2 rounded-[14px] bg-muted p-3";
/** A grey box of plain facts in a dialog. */
export const facts = "rounded-xl bg-[#f6f7f9]";
export const dangerButton = "flex min-h-11 w-full flex-none cursor-pointer items-center justify-center rounded-[10px] border-0 bg-[#dc2626] px-4 text-sm font-semibold text-white hover:bg-[#b91c1c] disabled:cursor-default disabled:bg-[#fecaca] disabled:text-[#7f1d1d]";
export const boxField = "w-full min-w-0 rounded-lg border-0 bg-card px-2.5 text-ui text-foreground outline-none focus-visible:ring-3 focus-visible:ring-primary/30 min-h-10 max-md:min-h-11";
export const iconButton = "grid size-9 flex-none cursor-pointer place-items-center rounded-lg border-0 bg-transparent text-muted-foreground hover:bg-hover hover:text-foreground max-md:size-11";

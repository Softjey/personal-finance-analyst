import { createCn } from "cn/config";

/**
 * Class joining that knows this theme's own type sizes. Without it `text-ui` reads as a colour and
 * silently drops the real text colour beside it.
 */
export const cn = createCn({ extend: { classGroups: { "font-size": [{ text: ["2xs", "ui", "title", "figure", "kpi", "page"] }] } } });

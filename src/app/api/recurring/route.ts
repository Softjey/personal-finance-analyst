import { z } from "zod";
import { mutate } from "@/lib/dataset/http";
import { getSetting, setSetting } from "@/lib/dataset/store";
import { HIDDEN_REGULAR_LIMIT, HIDDEN_REGULAR_SETTING } from "@/lib/settings/regular";

const Body = z.object({ key: z.string().min(1).max(300), hidden: z.boolean() });

/** "Not a regular payment", and taking that back. */
export async function POST(request: Request) {
  return mutate(request, Body, async ({ key, hidden }, userId) => {
    const others = (getSetting<string[]>(userId, HIDDEN_REGULAR_SETTING) ?? []).filter((item) => item !== key);
    setSetting(userId, HIDDEN_REGULAR_SETTING, hidden ? [...others, key].slice(-HIDDEN_REGULAR_LIMIT) : others);
    return {};
  });
}

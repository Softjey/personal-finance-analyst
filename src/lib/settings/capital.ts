/**
 * Which money counts as the person's capital: the three switches of the settings page. Saved per user;
 * a page address may still say otherwise for the view it opens.
 */
import { DEFAULT_TOGGLES, type CapitalToggles } from "@/lib/analytics/dashboard";
import { getSetting, setSetting } from "@/lib/dataset/store";

export const CAPITAL_SETTING = "capital";

export const capitalToggles = (userId: string): CapitalToggles => ({
  ...DEFAULT_TOGGLES,
  ...getSetting<Partial<CapitalToggles>>(userId, CAPITAL_SETTING),
});

export const saveCapitalToggles = (userId: string, patch: Partial<CapitalToggles>): void =>
  setSetting(userId, CAPITAL_SETTING, { ...capitalToggles(userId), ...patch });

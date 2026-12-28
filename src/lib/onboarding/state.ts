/**
 * Where an account is in its first sign-in, kept in its own settings so that it resumes on any
 * device. Only new accounts get the record: one without it, and one that finished, are past it.
 */
import { getSetting, setSetting } from "@/lib/dataset/store";
import type { Pick, Step } from "./steps";

export const ONBOARDING_SETTING = "onboarding";

export interface Onboarding {
  step: Step | "done";
  banks: string[];
  assistant: Pick | null;
}

/** The record of an unfinished first sign-in, or null. */
export const pendingOnboarding = (userId: string): (Onboarding & { step: Step }) | null => {
  const saved = getSetting<Onboarding>(userId, ONBOARDING_SETTING);
  return saved && saved.step !== "done" ? { ...saved, step: saved.step } : null;
};

export const saveOnboarding = (userId: string, state: Onboarding): void => setSetting(userId, ONBOARDING_SETTING, state);

export const startOnboarding = (userId: string): void => saveOnboarding(userId, { step: "currency", banks: [], assistant: null });

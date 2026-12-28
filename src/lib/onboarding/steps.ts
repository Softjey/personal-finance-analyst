/** The first sign-in: its screens in order, and the four stages shown above them. Safe for client code. */
export const STEPS = ["currency", "banks", "business", "assistant", "tour", "statement"] as const;
export type Step = (typeof STEPS)[number];

/** What was tapped on the assistant screen. */
export const PICKS = ["claude", "chatgpt", "gemini", "other", "ours"] as const;
export type Pick = (typeof PICKS)[number];

/** «Про тебе · Асистент · Можливості · Виписка» */
export const STAGES = ["you", "assistant", "tour", "statement"] as const;

export const stageOf = (step: Step): number => (step === "assistant" ? 1 : step === "tour" ? 2 : step === "statement" ? 3 : 0);

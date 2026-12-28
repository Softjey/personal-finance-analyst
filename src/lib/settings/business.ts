/**
 * «У мене є бізнес», a setting of the person. Off means no personal/business split anywhere: not in
 * forms, filters or figures. Accounts keep their kind, so switching it on again brings the split back.
 */
import { openUserDb } from "@/lib/db";
import { getSetting } from "@/lib/dataset/store";

export const HAS_BUSINESS_SETTING = "hasBusiness";

/** What the person chose; until they choose, on when they already have a business account. */
export const hasBusiness = (userId: string): boolean =>
  getSetting<boolean>(userId, HAS_BUSINESS_SETTING) ??
  openUserDb(userId).prepare("SELECT 1 FROM accounts WHERE kind = 'Business' LIMIT 1").get() !== undefined;

/** The conversion `getDataset` uses for this person, for writes that have to agree with what it shows. */
import { openUserDb } from "@/lib/db";
import { getRateHistory } from "@/lib/dataset/rate-history";
import { getRates } from "@/lib/dataset/rates";
import { createFx, type Fx } from "@/lib/fx";

export const getUserFx = async (userId: string): Promise<Fx> => {
  const db = openUserDb(userId);
  const currencies = (db.prepare("SELECT DISTINCT currency FROM accounts").all() as unknown as { currency: string }[]).map(
    (row) => row.currency
  );
  const { first } = db.prepare("SELECT MIN(date) AS first FROM transactions").get() as { first: string | null };
  const [rates, history] = await Promise.all([getRates(), first ? getRateHistory(currencies, first) : undefined]);
  return createFx(rates, history);
};

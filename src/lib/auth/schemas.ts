import { z } from "zod";
import { PASSWORD_MAX, PASSWORD_MIN } from "./password";

export const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const newPassword = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX);

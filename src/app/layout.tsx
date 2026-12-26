import type { Metadata } from "next";
import "./globals.css";
import "./styles/auth.css";
import "./styles/import.css";
import "./styles/chat.css";
import "./styles/mcp.css";
import "./styles/settings.css";
import "./styles/transactions.css";
import "./styles/categories.css";
import "./styles/personal.css";
import "./styles/lang.css";
import "./styles/filters.css";
import "./styles/start-import.css";
import { fontVariables } from "./fonts";
import { LangSync } from "@/components/lang-sync";
import { translate } from "@/lib/i18n";
import { LanguageProvider } from "@/lib/i18n-context";
import { requestLang } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: "Personal Finance Analyst", description: translate(await requestLang(), "meta.description") };
}

/**
 * Choices made before the server could read them live in localStorage only. This moves one into the
 * cookie before anything is painted, and loads the page again in that language.
 */
const carryOverChoice = `try{var m=/(?:^|; )pfa-lang=/;if(!m.test(document.cookie)){var v=localStorage.getItem("pfa-lang");if(v==="uk"||v==="en"||v==="pl"){document.cookie="pfa-lang="+v+"; Path=/; Max-Age=31536000; SameSite=Lax"+(location.protocol==="https:"?"; Secure":"");if(m.test(document.cookie)&&v!==document.documentElement.lang)location.reload()}}}catch(e){}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await requestLang();
  return (
    // The language switch updates the attribute itself, ahead of the next server render.
    <html lang={lang} className={fontVariables} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: carryOverChoice }} />
      </head>
      <body>
        <LanguageProvider initial={lang}>
          {children}
          <LangSync server={lang} />
        </LanguageProvider>
      </body>
    </html>
  );
}

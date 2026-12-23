import type { Metadata } from "next";
import "./globals.css";
import "./styles/import.css";
import "./styles/chat.css";
import "./styles/mcp.css";
import "./styles/settings.css";
import "./styles/transactions.css";

export const metadata: Metadata = {
  title: "Account Balance Analyzer",
  description: "Dashboard for account balances, incomes, and expenses based on your bank statements.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="uk">
      <body>{children}</body>
    </html>
  );
}

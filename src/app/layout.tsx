import type { Metadata } from "next";
import "./globals.css";
import "./styles/auth.css";
import "./styles/import.css";
import "./styles/chat.css";
import "./styles/mcp.css";
import "./styles/settings.css";
import "./styles/transactions.css";
import "./styles/categories.css";

export const metadata: Metadata = {
  title: "Personal Finance Analyst",
  description: "Upload your bank statements. AI shows where your money goes.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="uk">
      <body>{children}</body>
    </html>
  );
}

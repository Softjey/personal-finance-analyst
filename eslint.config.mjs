import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const config = [
  ...nextVitals,
  ...nextTypescript,
  // Built from src/mcp-view.
  { ignores: ["src/lib/charts/mcp-view.generated.ts"] },
];

export default config;

/** Where to go after signing in: a page of this site, or the start page. Safe for client code. */
export const safeNext = (value: string | null | undefined): string => {
  // Backslashes and control characters are read differently by browsers than by the URL parser.
  if (!value || value.length > 4000 || !value.startsWith("/") || /[\\\u0000-\u001f]/.test(value)) return "/";
  try {
    const url = new URL(value, "http://local");
    const path = url.pathname;
    // "/.//host" resolves to the path "//host", which a browser reads as another site.
    if (url.origin !== "http://local" || path.startsWith("//") || /^\/(api|sign-in)(\/|$)/.test(path)) return "/";
    return `${path}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
};

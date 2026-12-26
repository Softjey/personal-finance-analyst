import { describe, expect, it } from "vitest";
import { accountHref, ADD_ACCOUNT_PATH, showsStart, signInHref, UPLOAD_PATH } from "./start";

describe("account links", () => {
  it("send a visitor without an account through sign-in and back", () => {
    expect(accountHref(true, UPLOAD_PATH)).toBe("/import");
    expect(accountHref(false, UPLOAD_PATH)).toBe("/sign-in?next=%2Fimport&mode=signup");
    expect(accountHref(false, ADD_ACCOUNT_PATH)).toBe("/sign-in?next=%2Faccounts%3Fadd%3D1&mode=signup");
    expect(signInHref("/", "signin")).toBe("/sign-in?next=%2F&mode=signin");
    expect(new URL(signInHref(ADD_ACCOUNT_PATH), "http://app.test").searchParams.get("next")).toBe(ADD_ACCOUNT_PATH);
  });
});

describe("start block", () => {
  const page = { onData: true, hasData: false, href: "/", add: null };

  it("replaces every data page while there is no data", () => {
    for (const href of ["/", "/categories", "/transactions", "/accounts"]) expect(showsStart({ ...page, href })).toBe(true);
  });

  it("is gone once there is data, and never covers chat, connect or settings", () => {
    expect(showsStart({ ...page, hasData: true })).toBe(false);
    expect(showsStart({ ...page, onData: false, href: "/chat" })).toBe(false);
  });

  it("makes way for the add form only on the accounts page", () => {
    expect(showsStart({ ...page, href: "/accounts", add: "1" })).toBe(false);
    expect(showsStart({ ...page, href: "/transactions", add: "1" })).toBe(true);
    expect(showsStart({ ...page, href: "/accounts", add: "0" })).toBe(true);
  });
});

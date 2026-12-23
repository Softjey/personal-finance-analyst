import { describe, expect, it } from "vitest";
import { categorize } from "./categorize";

const of = (description: string, amount = -10) => categorize({ description, amount });

describe("categorize", () => {
  it.each([
    ["LIDL Berlin", "Groceries"],
    ["АТБ-Маркет 123", "Groceries"],
    ["Сільпо", "Groceries"],
    ["Biedronka 42", "Groceries"],
    ["NETFLIX.COM", "Subscriptions & Apps"],
    ["Uber *TRIP", "Transport"],
    ["Uber Eats", "Food Delivery"],
    ["Аптека Доброго Дня", "Healthcare"],
    ["Opłata za prąd", "Utilities"],
    ["ZUS", "Social Security"],
    ["Barber Brothers", "Personal Care"],
    ["Something unknown", "Other Expense"],
  ])("%s -> %s", (text, category) => expect(of(text)).toBe(category));

  it("separates income and transfers", () => {
    expect(of("Monthly SALARY", 100)).toBe("Income");
    expect(of("Lidl", 5)).toBe("Other Income");
    expect(categorize({ description: "x", amount: -1, isInternalTransfer: true })).toBe("Internal Transfer");
  });
});

describe("tokens that used to misfire", () => {
  it.each([
    ["Automatyczny przelew", "Other Expense"],
    ["Автоматичний платіж", "Other Expense"],
    ["ZAKUP W AUTOMACIE 12", "Vending"],
    ["Кавовий автомат", "Vending"],
    ["GOOGLE ADS 123", "Business Services"],
    ["Google Play", "Subscriptions & Apps"],
  ])("categorizes %j as %s", (description, category) => {
    expect(categorize({ description, amount: -1 })).toBe(category);
  });
});

import { at, GENERIC_STEPS, inCountry, maybe } from "./define";
import type { Bank } from "./types";

const ua = inCountry("UA");
const pl = inCountry("PL");

export const UKRAINE: Bank[] = [
  ua.reported("monobank", "monobank", {
    aliases: ["моно", "монобанк", "universalbank"],
    formats: ["CSV", "XLS", "PDF"],
    app: ["@app", { do: "@account", at: "mainScreen" }, at("Виписка", "cardScreen"), "@period", { do: "@share", at: "shareIcon", unsure: true }, "@format", "@save"],
    notes: ["appOnly", "email", "namesVary"],
    sources: [
      "https://www.strum.capital/en/help/budget/bank-statement-import/",
      "https://drupee.app/import-bank-statement/",
      "https://mindua.org/tips/vypyska-monobank-za-khvylynu-usi-sposoby-otrymaty-ii-bez-cherh-i-dzvinkiv.html",
      "https://finance.ua/ua/cards/kak-poluchit-v-banke-spravku",
    ],
  }),
  ua.reported("privatbank", "ПриватБанк", {
    aliases: ["privat", "privatbank", "приват24", "privat24"],
    formats: ["XLSX", "PDF"],
    web: ["@signin", "Мої рахунки", "@account", maybe("Показати виписки"), "@period", { do: "@export", at: "documentIcon", unsure: true }, "@save"],
    app: ["@app", { do: "@account", at: "mainScreen" }, maybe("Історія"), "@period", maybe("Сформувати виписку", "threeDots"), "@save"],
    notes: ["namesVary"],
    sources: [
      "https://privatbank-card.com.ua/uk/vipiska-z-rakhunku-u-privat-banku/",
      "https://midni.finance/blog/import-vypysky-pryvatbank/",
      "https://bigenergy.com.ua/instruktsii/privat24/trenazher/",
    ],
  }),
  ua.reported("oschadbank", "Ощадбанк", {
    aliases: ["oschad", "ощад 24/7"],
    formats: ["PDF", "XLS"],
    web: ["@signin", "Картки та рахунки", "@account", "Сервіси та виписки", "Виписка за довільний період", "@period", maybe("@format"), "@save"],
    app: ["@app", { do: "@account", at: "mainScreen" }, "Реквізити та виписки", "Виписки та довідки", "Виписка за рахунком дебетової карти", "@period", "Замовити"],
    notes: ["checkFormat", "namesVary"],
    sources: ["https://finance.novyny.live/vid-kliientiv-oshchadbanku-vimagaiut-dani-za-rakhunkom-iak-otrimati-257028.html", "https://minfin.com.ua/ua/company/oschadbank/hotline/34/"],
  }),
  ua.reported("pumb", "ПУМБ", {
    aliases: ["pumb", "перший український міжнародний банк"],
    formats: ["PDF"],
    web: ["@signin", "@account", "Виписка", "@period", "@save"],
    sources: ["https://www.strum.capital/en/help/budget/bank-statement-import/"],
  }),
  ua.reported("raiffeisen-ua", "Райффайзен Банк", {
    aliases: ["raiffeisen", "аваль", "myraif"],
    formats: ["PDF"],
    app: ["@app", "@account", "Довідка про рух коштів", "@period", "@save"],
    sources: ["https://www.strum.capital/en/help/budget/bank-statement-import/"],
  }),
  ua.unconfirmed("a-bank", "А-Банк", "https://a-bank.com.ua", {
    aliases: ["abank", "abank24"],
    app: GENERIC_STEPS,
    web: undefined,
  }),
  ua.reported("sense", "Sense Bank", {
    aliases: ["сенс", "alfa", "альфа"],
    formats: ["CSV", "PDF"],
    app: ["@app", "Більше", "Довідки та виписки", "Виписка за рахунком", "@account", "@period", "@format", "Сформувати"],
    sources: ["https://www.strum.capital/en/help/budget/bank-statement-import/"],
  }),
  ua.reported("ukrsib", "UKRSIBBANK", {
    aliases: ["укрсиббанк", "ukrsib"],
    formats: ["XLS", "PDF"],
    web: ["@signin", "@account", "Останні операції", "Експорт в Excel"],
    sources: ["https://www.strum.capital/en/help/budget/bank-statement-import/"],
  }),
  ua.unconfirmed("otp-ua", "ОТП Банк", "https://en.otpbank.com.ua/privateclients/payments/accounts/", { aliases: ["otp"] }),
  ua.unconfirmed("ukrgasbank", "Укргазбанк", "https://www.ukrgasbank.com", {
    aliases: ["ukrgasbank", "екобанк"],
  }),
  ua.unconfirmed("izibank", "izibank", "https://izibank.com.ua", {
    aliases: ["ізібанк", "таскомбанк"],
    app: GENERIC_STEPS,
    web: undefined,
  }),
  ua.unconfirmed("credit-agricole-ua", "Креді Агріколь Банк", "https://credit-agricole.ua", { aliases: ["credit agricole", "ca+"] }),
];

export const POLAND: Bank[] = [
  pl.official("mbank", "mBank", {
    formats: ["CSV", "PDF"],
    web: ["@signin", "Płatności", "Historia", "Lista operacji", "@account", "@period", "Pobierz listę", "@format"],
    notes: ["mbankNewView", "history5y", "appUnsure"],
    help: "https://www.mbank.pl/indywidualny/aplikacja-i-serwis/platnosci/historia-operacji/",
    sources: ["https://www.mbank.pl/indywidualny/aplikacja-i-serwis/platnosci/historia-operacji/", "https://www.mbank.pl/artykuly/pokazemy-nowa-historie-operacji/"],
  }),
  pl.reported("pko", "PKO BP", {
    aliases: ["pko bank polski", "ipko", "iko", "inteligo"],
    formats: ["XLS", "CSV", "PDF"],
    web: ["@signin", "Historia", "Zrealizowane", "@account", "@period", at("Pobierz zestawienie", "underList"), "@format", "@save"],
    app: ["@app", "@account", "Historia", "@period", maybe("Pobierz")],
    notes: ["older90"],
    sources: ["https://sumawplat.pl/pko/", "https://sukcesywny.pl/jak-pobrac-wyciag-potwierdzenie-pko-bp/", "https://p2p.info.pl/jak-pobrac-wyciag-z-ipko-na-komputer-i-w-aplikacji-mobilnej/"],
  }),
  pl.reported("pekao", "Bank Pekao", {
    aliases: ["pekao24", "peopay"],
    formats: ["CSV", "PDF"],
    web: ["@signin", maybe("Historia i analiza finansowa"), "@account", "@period", "@export", "@format", "@save"],
    notes: ["rowLimit", "older90", "appUnsure"],
    help: "https://www.pekao.com.pl/dam/jcr:254ca345-5938-4bf8-a8c1-75367d53e222/26_01_Przewodnik_po_Pekao24.pdf",
    sources: ["https://www.pekao.com.pl/dam/jcr:254ca345-5938-4bf8-a8c1-75367d53e222/26_01_Przewodnik_po_Pekao24.pdf", "https://ai-budget.pl/blog/pl/import-wyciagu-pekao/"],
  }),
  pl.unconfirmed("ing-pl", "ING Bank Śląski", "https://www.ing.pl", {
    aliases: ["ing", "moje ing"],
    formats: ["CSV", "PDF"],
  }),
  pl.reported("erste-pl", "Erste Bank Polska (Santander)", {
    aliases: ["santander", "bz wbk", "erste"],
    formats: ["PDF"],
    web: ["@signin", "Historia", "Pobierz wyciąg", "@period", "Pobierz"],
    notes: ["checkFormat"],
    sources: ["https://totalmoney.pl/artykuly/wyciag-z-konta-bankowego--jak-go-pobrac", "https://moneteo.com/artykuly/wyciag-z-konta-bankowego"],
  }),
  pl.reported("millennium", "Bank Millennium", {
    aliases: ["millenet"],
    formats: ["CSV", "XLS", "PDF"],
    web: ["@signin", "@account", maybe("Historia operacji"), "@period", "@format", "@save"],
    notes: ["checkFormat"],
    sources: ["https://bankmillennium.pl/en/biznes/e-banking/internet-banking/millenet-for-individuals-biznes/capabilities", "https://www.bankmillennium.pl/en/pierwszykrokonline/poznaj-aplikacje"],
  }),
  pl.reported("alior", "Alior Bank", {
    formats: ["CSV", "PDF"],
    months: 3,
    web: ["@signin", "Historia operacji", "@account", "@period", "@format", "@save"],
    notes: ["quarter"],
    sources: ["https://freenance.io/integracje/alior/"],
  }),
  pl.unconfirmed("bnp-pl", "BNP Paribas Bank Polska", "https://www.bnpparibas.pl", { aliases: ["goonline", "bgż"] }),
  pl.unconfirmed("credit-agricole-pl", "Credit Agricole Bank Polska", "https://static.credit-agricole.pl/asset/t/a/b/tabela-funkcjonalnosci-ca24_25093.pdf", {
    aliases: ["ca24"],
    notes: ["older90"],
  }),
  pl.unconfirmed("velobank", "VeloBank", "https://freenance.io/integracje/velo-bank/", { aliases: ["getin"], formats: ["CSV", "PDF"] }),
  pl.unconfirmed("citi-handlowy", "Citi Handlowy", "https://www.citibank.pl", {
    aliases: ["citibank"],
  }),
  pl.unconfirmed("pocztowy", "Bank Pocztowy", "https://www.pocztowy.pl"),
  pl.unconfirmed("nest", "Nest Bank", "https://nestbank.pl"),
];

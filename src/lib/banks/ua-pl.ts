import { GENERIC_STEPS, inCountry } from "./define";
import type { Bank } from "./types";

const ua = inCountry("UA");
const pl = inCountry("PL");

export const UKRAINE: Bank[] = [
  ua.reported("monobank", "monobank", {
    aliases: ["моно", "монобанк", "universalbank"],
    formats: ["CSV", "XLS", "PDF"],
    app: ["@app", "@account", "Виписка", "@period", "@format", "@save"],
    notes: ["appOnly", "checkFormat"],
    sources: [
      "https://bankchart.com.ua/plastikovi_kartki/novini/yak_otrimati_vipisku_pro_stan_rahunku_v_monobank_",
      "https://taxer.ua/uk/kb/yak-otrymaty-csv-fail-vypysky-u-monobank",
    ],
  }),
  ua.reported("privatbank", "ПриватБанк", {
    aliases: ["privat", "privatbank", "приват24", "privat24"],
    formats: ["XLSX", "PDF"],
    web: ["@signin", "Усі послуги", "Послуги", "Створити довідку", "Виписка", "@account", "@period", "Сформувати"],
    app: ["@app", "@account", "Виписка", "@period", "Завантажити"],
    notes: ["rowLimit"],
    sources: [
      "https://bankchart.com.ua/spozhivchi_krediti/novini/yak_podivitisya_istoriyu_platezhiv_privatbanku",
      "https://privatbank-card.com.ua/uk/vipiska-z-rakhunku-u-privat-banku/",
    ],
  }),
  ua.unconfirmed("oschadbank", "Ощадбанк", "https://fbc.biz.ua/news/ekonomika-uk/yak-otrimati-dovidku-pro-rahunok-v-oshhadbanku-pokrokovo-dlya-kliyentiv/", {
    aliases: ["oschad", "ощад 24/7"],
  }),
  ua.unconfirmed("pumb", "ПУМБ", "https://www.pumb.ua", { aliases: ["pumb", "перший український міжнародний банк"] }),
  ua.unconfirmed("raiffeisen-ua", "Райффайзен Банк", "https://raiffeisen.ua", { aliases: ["raiffeisen", "аваль", "myraif"] }),
  ua.unconfirmed("a-bank", "А-Банк", "https://a-bank.com.ua", { aliases: ["abank", "abank24"], app: GENERIC_STEPS, web: undefined }),
  ua.unconfirmed("sense", "Sense Bank", "https://sensebank.ua", { aliases: ["сенс", "alfa", "альфа"] }),
  ua.unconfirmed("ukrsib", "UKRSIBBANK", "https://ukrsibbank.com", { aliases: ["укрсиббанк", "ukrsib"] }),
  ua.unconfirmed("otp-ua", "ОТП Банк", "https://en.otpbank.com.ua/privateclients/payments/accounts/", { aliases: ["otp"] }),
  ua.unconfirmed("ukrgasbank", "Укргазбанк", "https://www.ukrgasbank.com", { aliases: ["ukrgasbank", "екобанк"] }),
  ua.unconfirmed("izibank", "izibank", "https://izibank.com.ua", { aliases: ["ізібанк", "таскомбанк"], app: GENERIC_STEPS, web: undefined }),
  ua.unconfirmed("credit-agricole-ua", "Креді Агріколь Банк", "https://credit-agricole.ua", { aliases: ["credit agricole", "ca+"] }),
];

export const POLAND: Bank[] = [
  pl.official("mbank", "mBank", {
    formats: ["CSV", "PDF"],
    months: 60,
    web: ["@signin", "Finanse", "Historia", "Zestawienie operacji", "@account", "@period", "@format", "@save"],
    sources: [
      "https://www.mbank.pl/indywidualny/aplikacja-i-serwis/pytania-i-odpowiedzi-serwis/historia-w-serwisie-transakcyjnym/",
      "https://www.mbank.pl/indywidualny/aplikacja-i-serwis/platnosci/historia-operacji/",
    ],
  }),
  pl.reported("pko", "PKO BP", {
    aliases: ["pko bank polski", "ipko", "iko", "inteligo"],
    formats: ["XLS", "CSV", "PDF"],
    web: ["@signin", "Historia", "Zrealizowane", "@account", "@period", "Pobierz zestawienie", "@format"],
    notes: ["older90"],
    sources: ["https://sumawplat.pl/pko/", "https://p2p.info.pl/jak-pobrac-wyciag-z-ipko-na-komputer-i-w-aplikacji-mobilnej/"],
  }),
  pl.reported("pekao", "Bank Pekao", {
    aliases: ["pekao24", "peopay"],
    formats: ["CSV", "PDF"],
    web: ["@signin", "@account", "@history", "@period", "@format", "@save"],
    notes: ["rowLimit"],
    sources: ["https://www.pekao24.pl/_usercontent/_file/Pekao24_przewodnik_16_11_2021.pdf"],
  }),
  pl.unconfirmed("ing-pl", "ING Bank Śląski", "https://www.ing.pl", { aliases: ["ing", "moje ing"], formats: ["CSV", "PDF"] }),
  pl.reported("erste-pl", "Erste Bank Polska (Santander)", {
    aliases: ["santander", "bz wbk", "erste"],
    formats: ["PDF"],
    web: ["@signin", "Historia", "Pobierz wyciąg", "@period", "Pobierz"],
    notes: ["checkFormat"],
    sources: ["https://totalmoney.pl/artykuly/wyciag-z-konta-bankowego--jak-go-pobrac", "https://moneteo.com/artykuly/wyciag-z-konta-bankowego"],
  }),
  pl.official("millennium", "Bank Millennium", {
    aliases: ["millenet"],
    formats: ["CSV", "XLS", "PDF"],
    web: ["@signin", "@account", "Historia operacji", "@period", "@format", "@save"],
    notes: ["checkFormat"],
    sources: [
      "https://bankmillennium.pl/en/biznes/e-banking/internet-banking/millenet-for-individuals-biznes/capabilities",
      "https://www.bankmillennium.pl/en/pierwszykrokonline/poznaj-aplikacje",
    ],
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
  pl.unconfirmed("citi-handlowy", "Citi Handlowy", "https://www.citibank.pl", { aliases: ["citibank"] }),
  pl.unconfirmed("pocztowy", "Bank Pocztowy", "https://www.pocztowy.pl"),
  pl.unconfirmed("nest", "Nest Bank", "https://nestbank.pl"),
];

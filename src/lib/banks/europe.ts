import { GENERIC_STEPS, inCountry } from "./define";
import type { Bank } from "./types";

const de = inCountry("DE");
const cz = inCountry("CZ");
const sk = inCountry("SK");
const es = inCountry("ES");
const pt = inCountry("PT");
const it = inCountry("IT");
const fr = inCountry("FR");
const nl = inCountry("NL");
const gb = inCountry("GB");
const ie = inCountry("IE");

export const EUROPE: Bank[] = [
  de.reported("sparkasse", "Sparkasse", {
    formats: ["CSV", "PDF"],
    months: 3,
    web: ["@signin", "@account", "@period", "Exportieren", "@format"],
    notes: ["webOnly", "quarter"],
    sources: ["https://imagetotable.ai/blog/extract-sparkasse-kontoauszug-excel"],
  }),
  de.reported("deutsche-bank", "Deutsche Bank", {
    formats: ["CSV", "PDF"],
    web: ["@signin", "Umsätze", "@account", "@period", "Exportieren", "@format"],
    sources: ["https://help.lexware.de/de-form/articles/548903-lexware-office-deutsche-bank-anbinden"],
  }),
  de.official("commerzbank", "Commerzbank", {
    formats: ["CSV", "PDF"],
    months: 24,
    web: ["@signin", "@account", "PDF / CSV", "@format", "Exportieren"],
    notes: ["webOnly"],
    sources: ["https://www.commerzbank.de/service/wie-kann-ich-meine-umsaetze-exportieren/"],
  }),
  de.official("ing-de", "ING Deutschland", {
    aliases: ["ing", "ing-diba"],
    formats: ["XLSX", "PDF"],
    web: ["@signin", "Umsatzanzeige", "@period", "Exportieren", "@format"],
    sources: ["https://www.ing.de/hilfe/zahlungsverkehr/ueberweisen/umsaetze/"],
  }),
  de.reported("dkb", "DKB", {
    aliases: ["deutsche kreditbank"],
    formats: ["CSV", "PDF"],
    web: ["@signin", "@account", "Umsatzübersicht", "@period", "Exportieren", "@format"],
    notes: ["webOnly"],
    sources: ["https://www.dkb.de/fragen-antworten/"],
  }),
  de.reported("volksbank", "Volksbank Raiffeisenbank", {
    aliases: ["vr bank", "raiffeisen"],
    formats: ["CSV", "PDF"],
    web: ["@signin", "@account", "@history", "@period", "Exportieren", "@format"],
    sources: [
      "https://www.vrbank-ke-oa.de/content/dam/f0283-0/cloud-transfer/Homepage/OnlineBanking/Services/Download-und-Demos/Anleitung%20Ums%C3%A4tze%20exportieren.pdf",
    ],
  }),

  cz.reported("ceska-sporitelna", "Česká spořitelna", {
    aliases: ["george", "csas", "erste"],
    formats: ["XLSX", "PDF"],
    web: ["@signin", "@account", "@history", "@period", "Export", "@format"],
    sources: ["https://www.csas.cz/en/business-and-companies/page/george"],
  }),
  cz.unconfirmed("csob-cz", "ČSOB", "https://www.csob.cz"),
  cz.reported("komercni", "Komerční banka", {
    aliases: ["kb", "mojebanka"],
    formats: ["CSV", "PDF"],
    web: ["@signin", "Historie transakcí", "@account", "@period", "@format", "@save"],
    notes: ["checkFormat"],
    sources: ["https://mojebanka.kb.cz/help_en/a37.htm", "https://mojebanka.kb.cz/help_en/a06.htm"],
  }),
  cz.reported("fio", "Fio banka", {
    formats: ["CSV", "PDF"],
    web: GENERIC_STEPS,
    sources: ["https://www.fio.cz/about-us/faq/banking-services/1-internetbanking-smartbanking"],
  }),
  cz.unconfirmed("air-bank", "Air Bank", "https://www.airbank.cz"),

  sk.unconfirmed("slsp", "Slovenská sporiteľňa", "https://www.slsp.sk", { aliases: ["george", "slsp", "erste"] }),
  sk.official("vub", "VÚB banka", {
    aliases: ["vub banking"],
    formats: ["XLSX", "PDF"],
    app: ["@app", "@account", "@history", "Export", "@format"],
    sources: ["https://www.vub.sk/document/documents/VUB/VUB-Banking-manual-funkcie.pdf"],
  }),
  sk.reported("tatra", "Tatra banka", {
    aliases: ["tb"],
    formats: ["CSV", "XLS", "PDF"],
    web: GENERIC_STEPS,
    sources: ["https://www.tatrabanka.sk/sk/personal/ucet-platby/internet-banking/"],
  }),

  es.official("santander-es", "Banco Santander", {
    formats: ["XLS", "PDF"],
    months: 24,
    web: ["Acceso clientes", "@account", "@history", "@period", "@format", "@save"],
    app: ["@app", "@account", "Filtros", "Descargar"],
    sources: ["https://www.bancosantander.es/faqs/particulares/operativa-banca-digital/como-consultar-descargar-movimientos-cuenta"],
  }),
  es.unconfirmed("bbva", "BBVA", "https://www.bbva.es/finanzas-vistazo/ef/cuentas/extracto-bancario.seg-personas.html"),
  es.reported("caixabank", "CaixaBank", {
    aliases: ["la caixa", "imagin"],
    formats: ["XLS", "PDF"],
    web: ["@signin", "Mis cuentas", "@account", "@history", "@period", "@format", "@save"],
    sources: ["https://finantres.com/extractos-caixabank/"],
  }),

  pt.unconfirmed("cgd", "Caixa Geral de Depósitos", "https://www.cgd.pt", { aliases: ["cgd", "caixadirecta"] }),
  pt.official("millennium-bcp", "Millennium bcp", {
    formats: ["XLS", "CSV"],
    web: ["@signin", "Accounts", "Balances and transactions", "@period", "Download", "@format"],
    sources: ["https://www.millenniumbcp.pt/en/help/homebanking/manage-account"],
  }),
  pt.unconfirmed("activobank", "ActivoBank", "https://www.activobank.pt"),

  it.unconfirmed("intesa", "Intesa Sanpaolo", "https://www.aranzulla.it/come-scaricare-estratto-conto-intesa-sanpaolo-2005811.html"),
  it.reported("unicredit", "UniCredit", {
    formats: ["PDF"],
    web: ["@signin", "I miei conti", "@account", "@period", "@save"],
    notes: ["checkFormat"],
    sources: ["https://www.aranzulla.it/come-scaricare-lista-movimenti-unicredit-1549884.html"],
  }),
  it.reported("poste", "Poste Italiane", {
    aliases: ["bancoposta", "postepay"],
    formats: ["XLS", "PDF"],
    web: ["@signin", "@account", "Elenco movimenti", "@period", "@format", "@save"],
    sources: [
      "https://www.aranzulla.it/come-scaricare-estratto-conto-poste-italiane-1871982.html",
      "https://www.poste.it/conti-correnti-bancoposta/estratto-conto-online",
    ],
  }),

  fr.reported("bnp-fr", "BNP Paribas", {
    formats: ["CSV", "PDF"],
    months: 3,
    web: ["@signin", "Comptes et contrats", "Télécharger mes opérations", "@account", "@period", "@format"],
    notes: ["quarter"],
    sources: ["https://invoicedataextraction.com/blog/convertir-releve-bnp-paribas-pdf-excel-pennylane-cegid-ebp"],
  }),
  fr.official("boursobank", "BoursoBank", {
    aliases: ["boursorama"],
    formats: ["CSV", "PDF"],
    web: ["@signin", "@account", "@period", "Exporter en Format CSV"],
    sources: [
      "https://www.boursobank.com/aide-en-ligne/banque/mes-releves-et-documents-bancaires/question/comment-et-sous-quels-formats-puis-je-exporter-mes-mouvements-de-compte-et-de-carte-bancaire-26780",
    ],
  }),
  fr.unconfirmed("credit-agricole-fr", "Crédit Agricole", "https://www.credit-agricole.fr/particulier/compte/service-bancaire/e-documents.html", {
    web: ["@signin", "Mes documents", "Consulter mes e-documents", "@account", "@save"],
  }),
  fr.unconfirmed("societe-generale", "Société Générale", "https://particuliers.sg.fr/services-en-ligne/releve-de-compte", { aliases: ["sg"] }),
  fr.official("banque-populaire", "Banque Populaire", {
    formats: ["CSV", "PDF"],
    web: ["@signin", "Gérer", "Télécharger les opérations", "@period", "@format"],
    sources: ["https://www.banquepopulaire.fr/faq-particuliers/comptes-et-documents/operations/comment-exporter-mes-operations/"],
  }),
  fr.official("caisse-epargne", "Caisse d'Epargne", {
    formats: ["CSV", "PDF"],
    web: ["@signin", "@account", "Télécharger les opérations", "@period", "@format"],
    sources: ["https://www.caisse-epargne.fr/faq-particuliers/comptes-et-documents/operations/comment-exporter-mes-operations/"],
  }),

  nl.reported("ing-nl", "ING Nederland", {
    aliases: ["ing", "mijn ing"],
    formats: ["CSV", "PDF"],
    web: ["@signin", "Af- en bijschrijvingen downloaden", "@account", "@period", "@format"],
    notes: ["webOnly"],
    sources: ["https://statementdecoder-web.onrender.com/convert/ing"],
  }),
  nl.official("rabobank", "Rabobank", {
    formats: ["CSV", "PDF"],
    web: ["@signin", "Transacties downloaden", "@account", "@format", "@period", "@save"],
    notes: ["business"],
    sources: ["https://www.rabobank.nl/bedrijven/betalen/service/financiele-overzichten/digitaal-zakelijk-rekeningafschrift-downloaden/"],
  }),
  nl.official("abn-amro", "ABN AMRO", {
    formats: ["XLS", "PDF"],
    months: 18,
    web: ["@signin", "Zelf regelen", "Bij- en afschrijvingen downloaden", "@account", "@period", "@format"],
    notes: ["noCsv"],
    sources: ["https://www.abnamro.nl/nl/prive/betalen/bij-en-afschrijvingen/downloaden.html"],
  }),

  gb.official("monzo", "Monzo", {
    formats: ["CSV", "PDF"],
    app: ["@app", "@account", "Bank statements", "@period", "@format"],
    sources: ["https://monzo.com/help/budgeting-overdrafts-savings/exporting-my-transactions"],
  }),
  gb.official("barclays", "Barclays", {
    formats: ["CSV", "PDF"],
    web: ["@signin", "@account", "Export", "@format"],
    sources: ["https://barclays.co.uk/help/online-banking/using-online-banking/export-data"],
  }),
  gb.official("hsbc-uk", "HSBC UK", {
    formats: ["PDF"],
    web: ["@signin", "@account", "Statements", "@period", "@save"],
    notes: ["checkFormat"],
    sources: ["https://www.hsbc.co.uk/help/banking-made-easy/online-statements/"],
  }),
  gb.reported("lloyds", "Lloyds Bank", {
    formats: ["CSV", "PDF"],
    months: 12,
    web: ["@signin", "@account", "Export transactions (CSV, QIF)", "@period", "@format"],
    notes: ["webOnly"],
    sources: ["https://www.docuclipper.com/blog/convert-lloyds-bank-statements-to-excel/"],
  }),
  gb.reported("natwest", "NatWest", {
    aliases: ["rbs"],
    formats: ["CSV", "PDF"],
    web: ["@signin", "Statements & transactions", "View transactions", "@period", "Export", "@format"],
    sources: ["https://www.natwest.com/support-centre/payments/general/how-do-i-download-my-credit-card-transactions-as-a-pdf.html"],
  }),
  gb.official("starling", "Starling Bank", {
    formats: ["CSV", "PDF"],
    app: ["@app", "@account", "Statements", "@period", "@format"],
    sources: ["https://www.starlingbank.com/features/statements/"],
  }),
  gb.official("santander-uk", "Santander UK", {
    formats: ["CSV", "PDF"],
    months: 12,
    web: ["@signin", "Download transactions", "@account", "@period", "@format"],
    notes: ["rowLimit", "checkFormat"],
    sources: ["https://www.santander.co.uk/uk/current-accounts/midata"],
  }),
  gb.reported("nationwide", "Nationwide", {
    formats: ["CSV", "PDF"],
    months: 12,
    web: ["@signin", "@account", "Download transactions", "@period", "@format"],
    notes: ["checkFormat"],
    sources: ["https://www.nationwide.co.uk/help/online-banking-help/about-midata", "https://invoicedataextraction.com/blog/nationwide-bank-statement-to-excel"],
  }),

  ie.official("aib", "AIB", {
    aliases: ["allied irish banks"],
    formats: ["CSV", "PDF"],
    months: 24,
    web: ["@signin", "Historical Transactions", "@account", "@period", "Export"],
    notes: ["webOnly"],
    sources: ["https://aib.ie/help-and-guidance/historical-transactions-faqs"],
  }),
  ie.official("boi", "Bank of Ireland", {
    aliases: ["365 online"],
    formats: ["CSV", "PDF"],
    web: ["@signin", "@account", "@history", "Export", "@format"],
    sources: ["https://www.bankofireland.com/help-centre/faq/can-i-make-changes-to-transactions-on-my-estatements"],
  }),
];

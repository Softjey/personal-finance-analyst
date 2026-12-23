const words = (list: string) => new Set(list.split(/\s+/));

/** Statement words that are never a person's name. Anything outside is suspect. */
export const VOCABULARY = words(`
  account accounts statement period from to of for the and on at in by balance opening closing available currency
  client customer holder owner name card cards date time type description details operation operations transaction
  transactions amount fee fees total summary page number no id reference payment payments transfer transfers top up
  topup withdrawal deposit exchange rate cashback commission interest credit debit incoming outgoing money paid
  received sent refund purchase atm cash running bal posted posting value booking status state completed pending
  reverted product current savings category merchant payer payee recipient sender beneficiary counterparty full last
  address sort code adres
  four digits exchanged converted direction source target created finished note notes memo check checking bank iban
  swift bic mcc before after title direct monthly pos ach wire online mobile zelle venmo

  wyciąg historia rachunek rachunku rachunkach konto konta karta karty karcie kartą za okres od do dla na z w po przed
  data daty operacji transakcji księgowania waluta walucie kwota kwoty saldo początkowe końcowe dostępne klient
  posiadacz właściciel opis typ rodzaj tytuł nadawca odbiorca nadawcy odbiorcy kontrahent numer nr referencyjny
  przelew przelewy wychodzący przychodzący zewnętrzny wewnętrzny własny płatność płatności zakup wypłata wpłata
  gotówki bankomat bankomacie blik opłata opłaty prowizja odsetki kapitalizacja zwrot uznania obciążenia suma razem
  strona liczba kategoria mobilny internetowy zlecenie stałe polecenie zapłaty telefon lista waluty sald rozliczenia
  transakcja płatniczą płatnicza elektroniczne zestawienie przy użyciu karcie prezent czynsz zakupy spożywcze rozrywka transport zdrowie rachunki inne

  виписка рахунок рахунку картка картки картку карті карток ваших за період з по від до на дата час опис деталі операції
  операція сума сумі валюта валюті залишок категорія тип комісія кешбек кешбеку курс клієнт власник держатель отримувач
  платник контрагент переказ перекази поповнення зняття готівки оплата покупка повернення відсотки назва номер разом
  після перед останні мсс призначення платежу сторінка банк адреса рнокпп єдрпоу фоп

  выписка счет счёт карта карты период дата время описание операция сумма валюта остаток категория комиссия курс клиент
  получатель отправитель перевод пополнение снятие оплата покупка возврат назначение платежа

  january february march april june july august september october november december feb mar apr may jun jul aug
  sep oct nov dec stycznia lutego marca kwietnia maja czerwca lipca sierpnia września października listopada grudnia
  січня лютого березня квітня травня червня липня серпня вересня жовтня листопада грудня

  pln usd eur uah gbp chf czk sek nok dkk huf ron try jpy cny cad aud zł грн
`);

/** Well-known merchants and business words: a capitalized phrase containing one is not a person. */
export const MERCHANT_WORDS = words(`
  uber bolt glovo wolt netflix spotify apple google amazon steam paypal allegro biedronka lidl żabka zabka orlen shell
  rossmann mcdonald mcdonalds starbucks kfc auchan carrefour ikea walmart target costco silpo novus rozetka сільпо атб

  market supermarket shop store sklep cafe coffee kawiarnia restaurant restauracja bar pizza bakery piekarnia apteka
  pharmacy hotel station stacja airlines fitness gym cinema kino taxi insurance energy telecom mobile services service
  group company foundation fundacja sp llc ltd inc gmbh plc spółka магазин аптека кафе ресторан маркет тов ооо пат
`);

/** Ready questions offered by the chat and listed on the MCP page. */
export interface ReadyPrompt {
  id: string;
  uk: string;
  en: string;
}

export const readyPrompts: readonly ReadyPrompt[] = [
  {
    id: "monthly-spending",
    en: "How much do I really spend per month, and how does that compare with my own guess? I will tell you my guess.",
    uk: "Скільки я насправді витрачаю за місяць і наскільки це відрізняється від моєї оцінки? Я назву свою суму.",
  },
  {
    id: "spending-shape",
    en: "How many of my largest payments make up half of my spending, and what share goes on small purchases?",
    uk: "Скільки найбільших платежів складають половину моїх витрат і яка частка припадає на дрібні покупки?",
  },
  {
    id: "why-more",
    en: "Why have I spent more in the last three months than in the three before?",
    uk: "Чому за останні три місяці я витрачаю більше, ніж за три попередні?",
  },
  {
    id: "recurring",
    en: "Which payments repeat every month or year, and which large ones come irregularly?",
    uk: "Які платежі повторюються щомісяця чи щороку, а які великі трапляються нерегулярно?",
  },
  {
    id: "save-painlessly",
    en: "Where is saving most worthwhile with the least effect on my quality of life?",
    uk: "Де найвигідніше заощаджувати так, щоб це найменше вплинуло на якість життя?",
  },
  {
    id: "runway-cut",
    en: "How long will my money last, and how would it change if I cut my spending on eating out by a third?",
    uk: "На скільки мені вистачить грошей і як це зміниться, якщо скоротити витрати на їжу поза домом на третину?",
  },
  {
    id: "half-year",
    en: "How much money do I need for the next six months?",
    uk: "Скільки грошей мені потрібно на наступні пів року?",
  },
  {
    id: "forecast-accuracy",
    en: "Forecast my next six months. How accurately could the last half-year have been predicted?",
    uk: "Спрогнозуй наступні пів року. Наскільки точно можна було б передбачити попередні?",
  },
];

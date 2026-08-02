// Automatic item pictures based on the item name.
// 1) Uploaded photo (item.image) always wins.
// 2) Known keywords -> free stock photo URL (TheMealDB ingredient images).
// 3) Fallback -> food emoji icon by keyword/category (always works, no network).

const mealdb = (n) => "https://www.themealdb.com/images/ingredients/" + n + "-Small.png";

// keyword -> photo URL (checked in order; first match wins)
const URL_KEYWORDS = [
  ["watermelon", mealdb("Watermelon")],
  ["pineapple", mealdb("Pineapple")],
  ["green apple", mealdb("Apple")],
  ["apple", mealdb("Apple")],
  ["grape", mealdb("Grapes")],
  ["orange", mealdb("Orange")],
  ["sathukudi", mealdb("Orange")],
  ["mosambi", mealdb("Orange")],
  ["lemon", mealdb("Lemon")],
  ["lime", mealdb("Lime")],
  ["fig", mealdb("Fig")],
  ["athi", mealdb("Fig")],
  ["mango", mealdb("Mango")],
  ["banana", mealdb("Banana")],
  ["strawberry", mealdb("Strawberries")],
  ["coconut", mealdb("Coconut")],
  ["carrot", mealdb("Carrots")],
  ["beetroot", mealdb("Beetroot")],
  ["pomegranate", mealdb("Pomegranate")],
  ["papaya", mealdb("Papaya")],
  ["guava", mealdb("Guava")],
];

// keyword -> emoji (checked in order; first match wins)
const EMOJI_KEYWORDS = [
  ["pani puri", "🥟"], ["bhel", "🥗"], ["dahi puri", "🥟"], ["puri", "🥟"],
  ["samosa", "🥟"], ["cutlet", "🍘"], ["murukku", "🥨"], ["vada", "🍩"],
  ["pakoda", "🍤"], ["bajji", "🍤"],
  ["omelette", "🍳"], ["omelet", "🍳"], ["egg", "🍳"],
  ["maggi", "🍜"], ["noodle", "🍜"], ["pasta", "🍝"],
  ["sandwich", "🥪"], ["burger", "🍔"], ["pizza", "🍕"], ["roll", "🌯"],
  ["fries", "🍟"], ["chips", "🍟"],
  ["tea", "☕"], ["chai", "☕"], ["coffee", "☕"], ["boost", "☕"], ["horlicks", "☕"],
  ["mojito", "🍹"], ["curacao", "🍹"], ["mint", "🍹"], ["soda", "🥤"],
  ["coke", "🥤"], ["pepsi", "🥤"], ["sprite", "🥤"], ["thums", "🥤"], ["fanta", "🥤"],
  ["water", "💧"],
  ["milkshake", "🥤"], ["shake", "🥤"],
  ["rose milk", "🥛"], ["paal", "🥛"], ["milk", "🥛"],
  ["lassi", "🥛"], ["buttermilk", "🥛"], ["mor", "🥛"],
  ["falooda", "🍨"], ["ice cream", "🍨"], ["icecream", "🍨"], ["kulfi", "🍦"],
  ["sarbath", "🧃"], ["juice", "🧃"],
  ["watermelon", "🍉"], ["pineapple", "🍍"], ["green apple", "🍏"], ["apple", "🍎"],
  ["grape", "🍇"], ["orange", "🍊"], ["lemon", "🍋"], ["lime", "🍋"], ["mango", "🥭"],
  ["banana", "🍌"], ["strawberry", "🍓"], ["coconut", "🥥"],
  ["combo", "🍱"],
];

const CATEGORY_EMOJI = {
  "Chaat Items": "🥗", "Chat Item": "🥗",
  "Fresh Juices": "🧃", "Fresh Juice": "🧃",
  "Milkshakes": "🥤",
  "Mojitos": "🍹", "Mojito": "🍹",
  "Maggi": "🍜",
  "Sandwiches": "🥪",
  "Quick Bites": "🍟",
  "Tea & Hot Drinks": "☕",
  "Cool Drinks": "🥤",
  "Packaged Water": "💧",
  "Lassi & Buttermilk": "🥛",
  "Falooda & Ice Cream": "🍨",
  "Combos": "🍱",
  "Add-ons": "🧀",
};

export function resolveAutoImage(item) {
  const name = (item.name || "").toLowerCase();
  let url = null;
  for (const [kw, u] of URL_KEYWORDS) {
    if (name.includes(kw)) { url = u; break; }
  }
  let emoji = null;
  for (const [kw, e] of EMOJI_KEYWORDS) {
    if (name.includes(kw)) { emoji = e; break; }
  }
  if (!emoji) emoji = CATEGORY_EMOJI[item.category] || "🍽️";
  return { url, emoji };
}

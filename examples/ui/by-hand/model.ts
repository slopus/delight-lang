import type { Loadable } from './kit/loadable.ts';

export const TAGS = { quick: 'Quick', vegetarian: 'Vegetarian', comfort: 'Comfort food', baking: 'Baking' };
export const SLOTS = { lunch: 'Lunch', dinner: 'Dinner' };
export const AISLES = {
  produce: 'Fruit and vegetables',
  dairy: 'Dairy',
  pantry: 'Pantry',
  other: 'Everything else',
};

export type Tag = keyof typeof TAGS;
export type Slot = keyof typeof SLOTS;
export type Aisle = keyof typeof AISLES;

export interface Recipe {
  id: string;
  name: string;
  photo: string | null;
  minutes: number;
  serves: number;
  tags: Tag[];
  ingredients: string[];
  steps: string[];
  favourite: boolean;
}

export interface Meal {
  id: string;
  recipe: Recipe;
  day: string;
  slot: Slot;
  serves: number;
}

export interface Item {
  id: string;
  name: string;
  amount: string;
  aisle: Aisle;
  bought: boolean;
}

/** What a form saves: without an id it is a new one. */
export type Draft<T> = Omit<T, 'id'> & { id?: string };

/** What the screens read. */
export interface Data {
  recipes: Loadable<Recipe[]>;
  favourites: Loadable<Recipe[]>;
  tonight: Loadable<Meal[]>;
  week: Loadable<Meal[]>;
  shopping: Loadable<Item[]>;
  recipe(id: string): Loadable<Recipe | null>;
}

/** What the screens send. */
export interface Actions {
  retry(name: keyof Data, id?: string): void;
  saveRecipe(recipe: Draft<Omit<Recipe, 'favourite'>>): Promise<void>;
  starRecipe(recipe: Recipe, favourite: boolean): Promise<void>;
  deleteRecipe(recipe: Recipe): Promise<void>;
  saveMeal(meal: Draft<Meal>): Promise<void>;
  unplanMeal(meal: Meal): Promise<void>;
  saveItem(item: Draft<Omit<Item, 'bought'>>): Promise<void>;
  tickItem(item: Item, bought: boolean): Promise<void>;
  clearBought(): Promise<void>;
}

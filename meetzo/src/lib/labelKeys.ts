// Map profile option values to translation keys under the "labels" namespace.
export const LABEL_KEYS: Record<string, string> = {
  woman: "women", man: "men", everyone: "everyone",
  no: "no", yes_occasionally: "occasionally", yes_regularly: "yes_regularly", socially: "socially", regularly: "regularly",
  everyday: "everyDay", often: "often", sometimes: "sometimes", never: "never",
  vegan: "vegan", vegetarian: "vegetarian", pescatarian: "pescatarian", kosher: "kosher", halal: "halal",
  carnivore: "carnivore", omnivore: "omnivore",
  lion: "lion", bear: "bear", wolf: "wolf", dolphin: "dolphin", unsure: "notSure",
  have_kids: "haveKids", want_kids: "wantKids", dont_want_kids: "dontWantKids", not_sure: "notSureYet",
  liberal: "liberal", moderate: "moderate", conservative: "conservative", not_political: "notPolitical",
  christianity: "christianity", islam: "islam", hinduism: "hinduism", buddhism: "buddhism", sikhism: "sikhism",
  judaism: "judaism", jainism: "jainism", shinto: "shinto", taoism: "taoism", bahai: "bahai",
  zoroastrianism: "zoroastrianism", spiritual: "spiritual", agnostic: "agnostic", atheist: "atheist",
  asian: "asian", black: "black", hispanic_latino: "hispanicLatino", middle_eastern: "middleEastern",
  native_american: "nativeAmerican", pacific_islander: "pacificIslander", white: "white", multiracial: "multiracial",
  prefer_not_to_say: "preferNotToSay", other: "other",
};

export function labelKey(val: string): string {
  return LABEL_KEYS[val] || val;
}

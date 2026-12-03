/**
 * One rule for every count on the screens: exactly 1 is singular; 0, 2 and more are plural.
 *
 *   countOf(1, 'youth organization')        // "1 youth organization"
 *   countOf(0, 'youth organization')        // "0 youth organizations"
 *   plural(n, 'Active Program')             // "Active Program" or "Active Programs" (the word only)
 *   plural(n, 'thing needs', 'things need') // give both forms for a sentence, a verb or an unusual phrase
 */

const IRREGULAR: Record<string, string> = {
  person: 'people', child: 'children', man: 'men', woman: 'women', analysis: 'analyses', criterion: 'criteria',
}

// words that look the same for one and for many
const SAME = new Set(['youth', 'staff', 'feedback', 'information', 'equipment', 'news', 'series', 'evidence'])

function keepCase(model: string, word: string) {
  if (model.length > 1 && model === model.toUpperCase()) return word.toUpperCase()
  return model[0] === model[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word
}

/** The plural of the last word of a phrase: "youth organization" → "youth organizations", "category" → "categories". */
export function pluralOf(phrase: string): string {
  return phrase.replace(/[A-Za-z]+$/, word => {
    const lower = word.toLowerCase()
    if (SAME.has(lower)) return word
    if (IRREGULAR[lower]) return keepCase(word, IRREGULAR[lower])
    if (word.length > 1 && word === word.toUpperCase()) return `${word}s`   // PPA → PPAs, ID → IDs
    if (/[^aeiou]y$/i.test(word)) return `${word.slice(0, -1)}ies`
    if (/(s|x|ch|sh)$/i.test(word)) return `${word}es`
    return `${word}s`
  })
}

export const isOne = (n: number | string | null | undefined) => n === 1 || n === '1'

/** The word (or whole phrase) that goes with a count, without the number. */
export function plural(n: number | string | null | undefined, one: string, many: string = pluralOf(one)): string {
  return isOne(n) ? one : many
}

/** The number and its word: "1 user", "1,200 users". */
export function countOf(n: number, one: string, many?: string): string {
  return `${n.toLocaleString()} ${plural(n, one, many)}`
}

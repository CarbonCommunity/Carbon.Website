const SPLIT = /[\n\r\p{Z}\p{P}]+/u
const HAN = /\p{Script=Han}+|\P{Script=Han}+/gu

/**
 * Splits a text into words for the search, the same way when the index is made and when somebody searches. Chinese puts no
 * spaces between words, so there every two characters that follow each other count as one.
 */
export const wordsOf = (text: string) =>
  text.split(SPLIT).flatMap((word) => {
    if (!/\p{Script=Han}/u.test(word)) return word
    return word.match(HAN)!.flatMap((part) => (/\p{Script=Han}/u.test(part) && part.length > 2 ? Array.from({ length: part.length - 1 }, (_, i) => part.slice(i, i + 2)) : part))
  })

"""One rule for every count in a message: exactly 1 is singular; 0, 2 and more are plural.

count_of(1, 'vote') -> '1 vote'
count_of(0, 'category') -> '0 categories'
plural(n, 'document is', 'documents are') -> the words only, for a sentence with a verb
"""
import re

IRREGULAR = {'person': 'people', 'child': 'children', 'man': 'men', 'woman': 'women', 'analysis': 'analyses', 'criterion': 'criteria'}
SAME = {'youth', 'staff', 'feedback', 'information', 'equipment', 'news', 'series', 'evidence'}


def _keep_case(model, word):
    if len(model) > 1 and model.isupper():
        return word.upper()
    return word[0].upper() + word[1:] if model[0].isupper() else word


def plural_of(phrase):
    """The plural of the last word of a phrase."""
    def last(m):
        word = m.group(0)
        low = word.lower()
        if low in SAME:
            return word
        if low in IRREGULAR:
            return _keep_case(word, IRREGULAR[low])
        if len(word) > 1 and word.isupper():
            return word + 's'
        if re.search(r'[^aeiou]y$', low):
            return word[:-1] + 'ies'
        if re.search(r'(s|x|ch|sh)$', low):
            return word + 'es'
        return word + 's'
    return re.sub(r'[A-Za-z]+$', last, phrase)


def plural(n, one, many=None):
    """The word (or phrase) that goes with a count, without the number."""
    return one if n == 1 else (many if many is not None else plural_of(one))


def count_of(n, one, many=None):
    """The number and its word: '1 user', '1,200 users'."""
    return f'{n:,} {plural(n, one, many)}'

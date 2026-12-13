"""crude english grapheme-to-phoneme conversion.

willow-talk-grade intelligibility is the aesthetic, so this does not need
to be a linguistics department. it needs: common-word exceptions, digraph
rules, vowel teams, silent-e, and no crashes on weird input. phonemes are
arpabet-flavoured (IY IH EH AE AA AO UH UW AH ER EY AY AW OY OW + consonants).
"""

from __future__ import annotations

import re

# common words whose spelling lies to children and synthesizers alike
EXCEPTIONS = {
    "the": "DH AH", "a": "AH", "an": "AE N", "and": "AE N D", "of": "AH V",
    "to": "T UW", "you": "Y UW", "we": "W IY", "i": "AY", "me": "M IY",
    "my": "M AY", "your": "Y AO R", "yours": "Y AO R Z", "our": "AW ER",
    "could": "K UH D", "would": "W UH D", "should": "SH UH D",
    "have": "HH AE V", "had": "HH AE D", "has": "HH AE Z",
    "was": "W AA Z", "were": "W ER", "are": "AA R", "is": "IH Z",
    "it": "IH T", "its": "IH T S", "in": "IH N", "on": "AA N",
    "all": "AO L", "one": "W AH N", "two": "T UW", "do": "D UW",
    "done": "D AH N", "gone": "G AO N", "come": "K AH M",
    "love": "L AH V", "above": "AH B AH V", "heart": "HH AA R T",
    "through": "TH R UW", "though": "DH OW", "thought": "TH AO T",
    "there": "DH EH R", "their": "DH EH R", "where": "W EH R",
    "what": "W AH T", "when": "W EH N", "who": "HH UW",
    "know": "N OW", "knew": "N UW", "now": "N AW", "how": "HH AW",
    "down": "D AW N", "out": "AW T", "about": "AH B AW T",
    "again": "AH G EH N", "against": "AH G EH N S T",
    "eye": "AY", "eyes": "AY Z", "fire": "F AY ER", "higher": "HH AY ER",
    "soul": "S OW L", "cold": "K OW L D", "hold": "HH OW L D",
    "say": "S EY", "says": "S EH Z", "said": "S EH D",
    "way": "W EY", "day": "D EY", "away": "AH W EY",
    "oh": "OW", "ooh": "UW", "yeah": "Y AE", "baby": "B EY B IY",
    "gonna": "G AH N AH", "wanna": "W AA N AH", "cause": "K AH Z",
    "ain't": "EY N T", "can't": "K AE N T", "won't": "W OW N T",
    "don't": "D OW N T", "didn't": "D IH D AH N T",
}

DIGRAPHS = [
    ("tch", "CH"), ("dge", "JH"), ("sh", "SH"), ("ch", "CH"),
    ("th", "TH"), ("ph", "F"), ("wh", "W"), ("ck", "K"),
    ("ng", "NG"), ("qu", "K W"), ("gh", ""), ("kn", "N"), ("wr", "R"),
]

VOWEL_TEAMS = [
    ("eigh", "EY"), ("igh", "AY"), ("ough", "AO"), ("augh", "AO"),
    ("ee", "IY"), ("ea", "IY"), ("ei", "EY"), ("ey", "EY"),
    ("ai", "EY"), ("ay", "EY"), ("oa", "OW"), ("oe", "OW"),
    ("oo", "UW"), ("ou", "AW"), ("ow", "AW"), ("oi", "OY"),
    ("oy", "OY"), ("au", "AO"), ("aw", "AO"), ("eu", "Y UW"),
    ("ew", "UW"), ("ie", "IY"), ("ue", "UW"), ("ui", "UW"),
]

R_CONTROLLED = [("ar", "AA R"), ("er", "ER"), ("ir", "ER"), ("or", "AO R"), ("ur", "ER")]

SINGLE = {
    "b": "B", "c": "K", "d": "D", "f": "F", "g": "G", "h": "HH",
    "j": "JH", "k": "K", "l": "L", "m": "M", "n": "N", "p": "P",
    "r": "R", "s": "S", "t": "T", "v": "V", "w": "W", "x": "K S",
    "y": "IY", "z": "Z",
    "a": "AE", "e": "EH", "i": "IH", "o": "AA", "u": "AH",
}

LONG_VOWEL = {"a": "EY", "e": "IY", "i": "AY", "o": "OW", "u": "Y UW"}


def word_to_phonemes(word: str) -> list[str]:
    """convert one word to a phoneme list. never raises on junk input."""
    w = word.lower().strip()
    w = w.strip(".,!?;:\"()[]{}")
    if not w:
        return []
    if w in EXCEPTIONS:
        return EXCEPTIONS[w].split()
    # contractions: strip the tail, convert the stem, re-attach a murmur
    tail: list[str] = []
    for suffix, phones in (("'re", ["ER"]), ("'ve", ["V"]), ("'ll", ["L"]),
                           ("'d", ["D"]), ("'s", ["S"]), ("n't", ["AH", "N", "T"])):
        if w.endswith(suffix) and len(w) > len(suffix):
            w = w[: -len(suffix)]
            tail = phones
            break
    w = re.sub(r"[^a-z]", "", w)
    if not w:
        return tail
    if w in EXCEPTIONS:
        return EXCEPTIONS[w].split() + tail

    # silent-e: vowel + consonant + final e lengthens the vowel
    long_at: dict[int, str] = {}
    if len(w) >= 3 and w.endswith("e") and w[-2] not in "aeiou" and w[-3] in "aeiou":
        long_at[len(w) - 3] = LONG_VOWEL[w[-3]]
        w = w[:-1]

    phones: list[str] = []
    i = 0
    while i < len(w):
        if i in long_at:
            phones.extend(long_at[i].split())
            i += 1
            continue
        matched = False
        for table in (DIGRAPHS, VOWEL_TEAMS, R_CONTROLLED):
            for grapheme, phone in table:
                if w.startswith(grapheme, i):
                    if phone:
                        phones.extend(phone.split())
                    i += len(grapheme)
                    matched = True
                    break
            if matched:
                break
        if matched:
            continue
        ch = w[i]
        # soft c/g before front vowels
        if ch == "c" and i + 1 < len(w) and w[i + 1] in "eiy":
            phones.append("S")
        elif ch == "g" and i + 1 < len(w) and w[i + 1] in "ei":
            phones.append("JH")
        elif ch == "y" and i == 0:
            phones.append("Y")
        elif ch in SINGLE:
            phones.extend(SINGLE[ch].split())
        i += 1
    # collapse doubled consonants (ll, ss, ff...) — spelling, not sound
    out: list[str] = []
    for p in phones + tail:
        if out and out[-1] == p and p not in ("IY", "UW", "AA", "AO"):
            continue
        out.append(p)
    return out or ["AH"]


def text_to_phonemes(text: str) -> list[str]:
    """convert a phrase; word boundaries become a short pause phoneme 'PAU'."""
    out: list[str] = []
    for word in text.split():
        phones = word_to_phonemes(word)
        if phones:
            if out:
                out.append("PAU")
            out.extend(phones)
    return out

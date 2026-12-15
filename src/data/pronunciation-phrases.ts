/**
 * Pronunciation Scorer content. The phrase list is copied verbatim from
 * pronunciation-prototype/HANDOFF.md (which matches the verified web prototype).
 * `hi` and `ro` have the same number of space-separated words; `tipWord` indexes
 * the word the tip is about.
 */
export type PronunciationCategoryId = 'greet' | 'home' | 'food' | 'shop' | 'travel' | 'date';

export type PronunciationCategory = { id: PronunciationCategoryId; name: string };

export type PronunciationPhrase = {
  id: string;
  cat: PronunciationCategoryId;
  hi: string;
  ro: string;
  en: string;
  tipWord: number;
  tip: string;
};

export const pronunciationCategories: readonly PronunciationCategory[] = [
  { id: 'greet', name: 'Greetings' },
  { id: 'home', name: 'Home & Family' },
  { id: 'food', name: 'Food & Dining' },
  { id: 'shop', name: 'Shopping' },
  { id: 'travel', name: 'Travel' },
  { id: 'date', name: 'Date Night' },
];

export const pronunciationPhrases: readonly PronunciationPhrase[] = [
  { id: 'g1', cat: 'greet', hi: 'नमस्ते, आप कैसे हैं?', ro: 'namaste, aap kaise haiṅ?', en: 'Hello, how are you?', tipWord: 3,
    tip: 'haiṅ — the ṅ is not a real “n”. Let the “ai” vowel hum through your nose and stop there.' },
  { id: 'g2', cat: 'greet', hi: 'मैं ठीक हूँ, धन्यवाद।', ro: 'maiṅ ṭheek hooṅ, dhanyavaad.', en: 'I’m fine, thank you.', tipWord: 1,
    tip: 'ṭheek — retroflex and aspirated: curl the tongue tip back to the roof of your mouth, then release with a puff of air.' },
  { id: 'g3', cat: 'greet', hi: 'आपसे मिलकर खुशी हुई।', ro: 'aapse milkar khushee huee.', en: 'Nice to meet you.', tipWord: 2,
    tip: 'khushee — kh is a “k” with a strong puff of breath, like the k-h in “backhand” said quickly.' },
  { id: 'g4', cat: 'greet', hi: 'मेरा नाम क्रिस है।', ro: 'meraa naam kris hai.', en: 'My name is Chris.', tipWord: 0,
    tip: 'meraa — the r is one quick tap of the tongue tip, like the “tt” in American “butter”. Don’t use the English r.' },
  { id: 'g5', cat: 'greet', hi: 'फिर मिलेंगे!', ro: 'phir mileṅge!', en: 'See you again!', tipWord: 1,
    tip: 'mileṅge — here ṅ before g is the “ng” of “finger”: mi-leng-ge, with a hard g.' },

  { id: 'h1', cat: 'home', hi: 'यह मेरा परिवार है।', ro: 'yah meraa parivaar hai.', en: 'This is my family.', tipWord: 2,
    tip: 'parivaar — two tapped r’s, and a soft v that sits between English v and w.' },
  { id: 'h2', cat: 'home', hi: 'मेरी पत्नी घर पर है।', ro: 'meree patnee ghar par hai.', en: 'My wife is at home.', tipWord: 2,
    tip: 'ghar — gh is a breathy “g”: voice the g and let breath spill out with it. The a is short, like the u in “but”.' },
  { id: 'h3', cat: 'home', hi: 'खाना तैयार है।', ro: 'khaanaa taiyaar hai.', en: 'The food is ready.', tipWord: 1,
    tip: 'taiyaar — dental t: touch your tongue tip to the back of your upper teeth, with no puff of air.' },
  { id: 'h4', cat: 'home', hi: 'दरवाज़ा बंद कर दो।', ro: 'darvaazaa band kar do.', en: 'Close the door.', tipWord: 0,
    tip: 'darvaazaa — dental d: tongue against the upper teeth, softer than the English d. Keep both aa’s long.' },
  { id: 'h5', cat: 'home', hi: 'बच्चे सो रहे हैं।', ro: 'bachche so rahe haiṅ.', en: 'The kids are sleeping.', tipWord: 0,
    tip: 'bachche — a doubled ch: hold the closure for a beat (bach-che), and keep it unaspirated, with no puff.' },

  { id: 'f1', cat: 'food', hi: 'मुझे भूख लगी है।', ro: 'mujhe bhookh lagee hai.', en: 'I’m hungry.', tipWord: 1,
    tip: 'bhookh — breathy bh at the start, aspirated kh at the end. Both need audible breath; the oo is long.' },
  { id: 'f2', cat: 'food', hi: 'एक चाय दीजिए।', ro: 'ek chaay deejiye.', en: 'One tea, please.', tipWord: 1,
    tip: 'chaay — Hindi ch is unaspirated. Hold a hand in front of your mouth: you should feel almost no puff.' },
  { id: 'f3', cat: 'food', hi: 'यह बहुत स्वादिष्ट है।', ro: 'yah bahut svaadishṭ hai.', en: 'This is very tasty.', tipWord: 2,
    tip: 'svaadishṭ — it ends in “shṭ”: curl the tongue back for both the sh and the retroflex ṭ, and release cleanly.' },
  { id: 'f4', cat: 'food', hi: 'थोड़ा कम तीखा, कृपया।', ro: 'thoṛaa kam teekhaa, kripayaa.', en: 'A little less spicy, please.', tipWord: 0,
    tip: 'thoṛaa — ṛ is a retroflex flap: curl the tongue back and flick it forward once. The th is a breathy dental t, not English “th”.' },
  { id: 'f5', cat: 'food', hi: 'पानी मिलेगा?', ro: 'paanee milegaa?', en: 'Could I get some water?', tipWord: 0,
    tip: 'paanee — p without a puff of air (like the p in “spin”), then two long vowels: paa-nee.' },

  { id: 's1', cat: 'shop', hi: 'यह कितने का है?', ro: 'yah kitne kaa hai?', en: 'How much is this?', tipWord: 1,
    tip: 'kitne — unaspirated k (as in “skit”) and a dental t with the tongue on the teeth: kit-ne.' },
  { id: 's2', cat: 'shop', hi: 'बहुत महँगा है।', ro: 'bahut mahaṅgaa hai.', en: 'It’s too expensive.', tipWord: 1,
    tip: 'mahaṅgaa — nasalise the second a and run it into the g: roughly “ma-hung-gaa”.' },
  { id: 's3', cat: 'shop', hi: 'क्या आप छूट देंगे?', ro: 'kyaa aap chhooṭ deṅge?', en: 'Will you give a discount?', tipWord: 2,
    tip: 'chhooṭ — chh is “ch” with a strong puff of breath; finish on a retroflex ṭ with the tongue curled back.' },
  { id: 's4', cat: 'shop', hi: 'मुझे यह चाहिए।', ro: 'mujhe yah chaahiye.', en: 'I want this one.', tipWord: 0,
    tip: 'mujhe — jh is a breathy “j”: one sound with breath behind it, not “j” followed by a separate “h”.' },
  { id: 's5', cat: 'shop', hi: 'क्या दूसरा रंग है?', ro: 'kyaa doosraa raṅg hai?', en: 'Do you have another colour?', tipWord: 2,
    tip: 'raṅg — start with a tapped r; ṅg is the “ng” of “sung” plus a light g. Rhymes with “rung”.' },

  { id: 't1', cat: 'travel', hi: 'स्टेशन कहाँ है?', ro: 'sṭeshan kahaaṅ hai?', en: 'Where is the station?', tipWord: 1,
    tip: 'kahaaṅ — a long nasalised aa at the end. No “n” sound: the air goes through your nose as the vowel fades.' },
  { id: 't2', cat: 'travel', hi: 'मुझे हवाई अड्डे जाना है।', ro: 'mujhe havaaee aḍḍe jaanaa hai.', en: 'I need to go to the airport.', tipWord: 2,
    tip: 'aḍḍe — a doubled retroflex ḍ: curl the tongue back, hold the closure briefly, then release.' },
  { id: 't3', cat: 'travel', hi: 'कितना समय लगेगा?', ro: 'kitnaa samay lagegaa?', en: 'How long will it take?', tipWord: 1,
    tip: 'samay — both a’s are short, like the u in “but”: “suh-muy”, not “sam-ay”.' },
  { id: 't4', cat: 'travel', hi: 'यहाँ रोक दीजिए।', ro: 'yahaaṅ rok deejiye.', en: 'Please stop here.', tipWord: 1,
    tip: 'rok — tapped r, then a pure “o” with no w-glide at the end (not like English “roke”).' },
  { id: 't5', cat: 'travel', hi: 'गाड़ी कितने बजे आएगी?', ro: 'gaaṛee kitne baje aaegee?', en: 'What time will the train come?', tipWord: 0,
    tip: 'gaaṛee — ṛ is a retroflex flap: the curled-back tongue flicks forward once. It is not a d and not an English r.' },

  { id: 'd1', cat: 'date', hi: 'तुम बहुत सुंदर लग रही हो।', ro: 'tum bahut sundar lag rahee ho.', en: 'You look very beautiful.', tipWord: 2,
    tip: 'sundar — n and d are both dental here (tongue on the upper teeth); end with a tapped r.' },
  { id: 'd2', cat: 'date', hi: 'क्या हम खाने पर चलें?', ro: 'kyaa ham khaane par chaleṅ?', en: 'Shall we go out for dinner?', tipWord: 2,
    tip: 'khaane — aspirated kh: a clear puff of air after the k. Without it, it sounds like a different word.' },
  { id: 'd3', cat: 'date', hi: 'मुझे तुम्हारी हँसी पसंद है।', ro: 'mujhe tumhaaree haṅsee pasand hai.', en: 'I love your laugh.', tipWord: 2,
    tip: 'haṅsee — nasalise the a before the s. There is no real “n”: the vowel itself goes through the nose.' },
  { id: 'd4', cat: 'date', hi: 'आज की शाम बहुत अच्छी थी।', ro: 'aaj kee shaam bahut achchhee thee.', en: 'This evening was wonderful.', tipWord: 4,
    tip: 'achchhee — hold the ch closure, then release it with a strong puff (ch + chh).' },
  { id: 'd5', cat: 'date', hi: 'मैं तुमसे प्यार करता हूँ।', ro: 'maiṅ tumse pyaar kartaa hooṅ.', en: 'I love you. (said by a man)', tipWord: 2,
    tip: 'pyaar — p and y glide together in one syllable, “pyaar”, not “pee-yaar”. End with a tapped r.' }
];

export function getPronunciationPhrase(id: string): PronunciationPhrase | undefined {
  return pronunciationPhrases.find((phrase) => phrase.id === id);
}

export function pronunciationCategoryName(id: PronunciationCategoryId): string {
  return pronunciationCategories.find((category) => category.id === id)?.name ?? '';
}

// Builds public/data/emoji.json (every emoji, grouped, searchable, with skin tones) from emojibase-data.
const fs = require('fs');
const path = require('path');
const data = require('emojibase-data/en/compact.json');
const GROUPS = ['Smileys & emotion', 'People & body', null, 'Animals & nature', 'Food & drink', 'Travel & places', 'Activities', 'Objects', 'Symbols', 'Flags'];
const out = data
  .filter((e) => e.group !== undefined && e.group !== 2 && e.unicode)
  .sort((a, b) => a.order - b.order)
  .map((e) => {
    const o = { u: e.unicode, n: e.label, g: e.group };
    if (e.tags?.length) o.t = e.tags.join(' ');
    if (e.skins?.length) o.s = e.skins.filter((s) => typeof s.tone === 'number').map((s) => s.unicode);
    return o;
  });
fs.writeFileSync(path.join(__dirname, '..', 'public', 'data', 'emoji.json'), JSON.stringify({ groups: GROUPS, emoji: out }));
console.log(`emoji.json: ${out.length} emoji`);

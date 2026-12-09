// Seeds demo users, a few matches, chats and a group. Run: npm run seed
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('./db');

const people = [
  ['Aarav', 23, 'male', 'female', 'Delhi', 'Product designer who sketches on the metro. Looking for someone to argue about fonts with.', ['Design', 'Coffee', 'Trekking', 'Indie music']],
  ['Diya', 22, 'female', 'male', 'Chandigarh', 'Med student, part-time baker. Will judge you by your chai order.', ['Baking', 'Books', 'Trekking', 'Chai']],
  ['Kabir', 25, 'male', 'everyone', 'Mumbai', 'Backend engineer. Weekends = cycling + street food.', ['Cycling', 'Street food', 'Coding', 'Coffee']],
  ['Meera', 24, 'female', 'everyone', 'Bengaluru', 'Classical dancer turned data analyst. Plants > people (mostly).', ['Dance', 'Plants', 'Data', 'Books']],
  ['Rohan', 26, 'male', 'female', 'Pune', 'Photographer chasing golden hour. Ask me about my film camera.', ['Photography', 'Travel', 'Indie music', 'Trekking']],
  ['Sara', 23, 'female', 'male', 'Jaipur', 'Architecture student. I will make you visit every old haveli in the city.', ['Architecture', 'Travel', 'Sketching', 'Coffee']],
  ['Ishaan', 24, 'male', 'everyone', 'Hyderabad', 'Stand-up open-micer, full-time optimist.', ['Comedy', 'Biryani', 'Football', 'Podcasts']],
  ['Zoya', 22, 'female', 'everyone', 'Kolkata', 'Literature nerd, poetry slam regular, collector of old postcards.', ['Poetry', 'Books', 'Chai', 'Film']],
  ['Neel', 27, 'male', 'female', 'Ahmedabad', 'Startup founder. Yes I can cook. No, not just Maggi.', ['Cooking', 'Startups', 'Cricket', 'Travel']],
  ['Anaya', 25, 'female', 'male', 'Goa', 'Marine biologist. Beach cleanups every Sunday, join me?', ['Ocean', 'Diving', 'Yoga', 'Photography']],
];

db.exec(`DELETE FROM view_once_opens; DELETE FROM translations; DELETE FROM reactions; DELETE FROM messages; DELETE FROM members; DELETE FROM conversations; DELETE FROM swipes;
  DELETE FROM contacts; DELETE FROM status_views; DELETE FROM statuses; DELETE FROM reel_comments; DELETE FROM reel_likes; DELETE FROM reels;
  DELETE FROM community_members; DELETE FROM communities; DELETE FROM users WHERE COALESCE(is_bot, 0) = 0;`);
db.exec("DELETE FROM sqlite_sequence WHERE name IN ('messages','conversations','statuses','reels','communities','reel_comments')");

const hash = bcrypt.hashSync('kidda123', 10);
const insUser = db.prepare('INSERT INTO users (email,password_hash,name,age,gender,interested_in,city,bio,interests,last_seen,username,phone) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
const ids = {};
people.forEach(([name, age, gender, into, city, bio, interests], i) => {
  ids[name] = Number(insUser.run(`${name.toLowerCase()}@kiddag.dev`, hash, name, age, gender, into, city, bio, JSON.stringify(interests),
    Date.now() - Math.random() * 36e5, name.toLowerCase(), `+9198765000${String(i).padStart(2, '0')}`).lastInsertRowid);
});

// The 4 login demo accounts only like the people they're matched with (so Discover isn't empty);
// every other demo profile has liked everyone, so liking them back = instant match.
const LOGIN = ['Aarav', 'Diya', 'Kabir', 'Meera'];
const PAIRS = [['Aarav', 'Diya'], ['Aarav', 'Kabir'], ['Diya', 'Kabir'], ['Aarav', 'Meera'], ['Diya', 'Meera']];
const paired = (a, b) => PAIRS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
const swipe = db.prepare("INSERT INTO swipes (swiper_id,target_id,dir) VALUES (?,?,'like')");
for (const a of Object.keys(ids)) for (const b of Object.keys(ids)) {
  if (a !== b && (!LOGIN.includes(a) || paired(a, b))) swipe.run(ids[a], ids[b]);
}

const t0 = Date.now() - 1000 * 60 * 60 * 5;
let tick = 0;
const at = () => t0 + (tick += 1000 * 60 * 3);
const insConv = db.prepare('INSERT INTO conversations (type,name,description,created_by,created_at) VALUES (?,?,?,?,?)');
const insMem = db.prepare('INSERT INTO members (conversation_id,user_id,role) VALUES (?,?,?)');
const insMsg = db.prepare('INSERT INTO messages (conversation_id,sender_id,type,body,created_at) VALUES (?,?,?,?,?)');

function direct(a, b, lines) {
  const c = Number(insConv.run('direct', null, '', ids[a], at()).lastInsertRowid);
  insMem.run(c, ids[a], 'member');
  insMem.run(c, ids[b], 'member');
  insMsg.run(c, null, 'system', 'You matched! Say hi to each other 👋', at());
  for (const [who, text] of lines) insMsg.run(c, ids[who], 'text', text, at());
  return c;
}

direct('Aarav', 'Diya', [
  ['Aarav', 'Hey Diya! Your bio made me laugh — what is the correct chai order then? ☕'],
  ['Diya', 'Kadak, less sugar, extra elaichi. Anything else is a red flag 🚩'],
  ['Aarav', 'Okay I passed. Also saw you like trekking — done Triund?'],
  ['Diya', 'Twice! Thinking of Kheerganga next month. You in?'],
]);
direct('Aarav', 'Kabir', [
  ['Kabir', 'Bro your design portfolio is sick'],
  ['Aarav', 'Haha thanks man, we should grab coffee sometime'],
  ['Kabir', 'भाई, संडे को राइड पे चलें? सुबह 6 बजे इंडिया गेट से 🚴'],
]);
direct('Diya', 'Kabir', [['Kabir', 'Hi Diya 👋']]);
direct('Aarav', 'Meera', []);
direct('Diya', 'Meera', [['Meera', 'Your baking pics 😍']]);

// Mark the swipes for matched pairs consistently.
const g = Number(insConv.run('group', 'Weekend Trek ⛰️', 'Planning Kheerganga — dates, gear, carpool', ids.Diya, at()).lastInsertRowid);
insMem.run(g, ids.Diya, 'admin');
for (const n of ['Aarav', 'Kabir', 'Meera']) insMem.run(g, ids[n], 'member');
insMsg.run(g, null, 'system', 'Diya created the group "Weekend Trek ⛰️"', at());
for (const [who, text] of [
  ['Diya', 'Okay team, Kheerganga on the 20th? 🏔️'],
  ['Kabir', 'I can drive, car fits 4'],
  ['Meera', "I'm in! Who's bringing the Maggi"],
  ['Aarav', 'Me. And a speaker 🎶'],
]) insMsg.run(g, ids[who], 'text', text, at());

// Everyone has read everything in the seed.
db.exec(`UPDATE members SET last_read_id = (SELECT COALESCE(MAX(id),0) FROM messages m WHERE m.conversation_id = members.conversation_id),
                            last_delivered_id = (SELECT COALESCE(MAX(id),0) FROM messages m WHERE m.conversation_id = members.conversation_id)`);
// …except Aarav, who has a couple of unread messages from Diya.
const ad = db.prepare("SELECT c.id FROM conversations c JOIN members a ON a.conversation_id=c.id AND a.user_id=? JOIN members b ON b.conversation_id=c.id AND b.user_id=? WHERE c.type='direct'").get(ids.Aarav, ids.Diya).id;
db.prepare('UPDATE members SET last_read_id = last_read_id - 2 WHERE conversation_id = ? AND user_id = ?').run(ad, ids.Aarav);

/* ---------- contacts ---------- */
const insContact = db.prepare('INSERT INTO contacts (owner_id, contact_id, nickname) VALUES (?,?,?)');
insContact.run(ids.Aarav, ids.Kabir, 'Kabir (college)');
insContact.run(ids.Diya, ids.Meera, null);

/* ---------- media helpers ---------- */
const { UPLOAD_DIR: UP, PRIVATE_DIR: PRIV_DIR } = require('./paths');
fs.mkdirSync(UP, { recursive: true });
const copyMedia = (src) => {
  const name = crypto.randomBytes(12).toString('hex') + path.extname(src);
  fs.copyFileSync(path.join(__dirname, '..', 'demo', src), path.join(UP, name));
  return `/uploads/${name}`;
};

/* ---------- a view-once photo (Kabir → Aarav) ---------- */
{
  const PRIV = PRIV_DIR;
  fs.mkdirSync(PRIV, { recursive: true });
  const name = crypto.randomBytes(12).toString('hex') + '.jpg';
  fs.copyFileSync(path.join(__dirname, '..', 'demo', 'status-sunset.jpg'), path.join(PRIV, name));
  const ak = db.prepare("SELECT c.id FROM conversations c JOIN members a ON a.conversation_id=c.id AND a.user_id=? JOIN members b ON b.conversation_id=c.id AND b.user_id=? WHERE c.type='direct'").get(ids.Aarav, ids.Kabir).id;
  db.prepare("INSERT INTO messages (conversation_id, sender_id, type, body, media_url, created_at, view_once) VALUES (?,?,'image',?,?,?,1)")
    .run(ak, ids.Kabir, 'sunset from the ride last week 🌅', `/private/${name}`, Date.now() - 20 * 60e3);
}

/* ---------- statuses (24h) ---------- */
const insStatus = db.prepare('INSERT INTO statuses (user_id,type,body,media_url,bg,created_at,expires_at) VALUES (?,?,?,?,?,?,?)');
const now = Date.now();
const st = (who, type, body, media, bg, minsAgo) => insStatus.run(ids[who], type, body, media, bg, now - minsAgo * 60e3, now - minsAgo * 60e3 + 864e5);
st('Diya', 'text', 'Baked cardamom buns at 2am. No regrets 🧁', null, 'linear-gradient(135deg,#ff4f6d,#ffb347)', 95);
st('Diya', 'image', 'Golden hour hits different', copyMedia('status-sunset.jpg'), null, 40);
st('Kabir', 'text', 'Who is up for a 40 km ride on Sunday? 🚴', null, 'linear-gradient(135deg,#00b4a0,#4f8bff)', 180);
st('Meera', 'text', 'Repotted 6 plants today. I am the plant parent now 🌿', null, 'linear-gradient(135deg,#2bb673,#b6e35b)', 20);
st('Aarav', 'text', 'New poster series dropping this week ✏️', null, 'linear-gradient(135deg,#7b5cff,#ff5fa2)', 60);

/* ---------- reels ---------- */
const insReel = db.prepare('INSERT INTO reels (user_id, media_url, media_type, caption, views, created_at) VALUES (?,?,?,?,?,?)');
const reelData = [
  ['Sara', 'reel1.mp4', 'Chai + sunset + haveli rooftops = perfect evening ☕🌇'],
  ['Anaya', 'reel2.mp4', 'Collected 40 kg of plastic this morning. Come join next Sunday! 🌊'],
  ['Ishaan', 'reel3.mp4', 'My first ever open mic. Hands were shaking 😅'],
  ['Rohan', 'reel4.mp4', 'Triund at dawn. Worth every step ⛰️'],
  ['Diya', 'reel5.mp4', 'Cardamom buns tutorial — recipe in comments 🧁'],
  ['Rohan', 'reel6.mp4', 'Shooting one roll of film around Pune 📸'],
];
const reelIds = reelData.map(([who, file, cap], i) => Number(insReel.run(ids[who], copyMedia(`reels/${file}`), 'video', cap, 120 + i * 37, now - (reelData.length - i) * 36e5).lastInsertRowid));
const like = db.prepare('INSERT INTO reel_likes (reel_id, user_id) VALUES (?,?)');
reelIds.forEach((r, i) => Object.values(ids).slice(0, 3 + i).forEach((u) => like.run(r, u)));
const cm = db.prepare('INSERT INTO reel_comments (reel_id, user_id, body, created_at) VALUES (?,?,?,?)');
cm.run(reelIds[4], ids.Meera, 'Recipe pleaseee 😍', now - 30e5);
cm.run(reelIds[4], ids.Diya, '2 cups flour, 1 tsp cardamom, lots of love 💛', now - 25e5);
cm.run(reelIds[3], ids.Aarav, 'Adding this to the Kheerganga plan!', now - 20e5);

/* ---------- communities ---------- */
function community(name, desc, admin, members, groups) {
  const c = Number(db.prepare('INSERT INTO communities (name, description, created_by, created_at) VALUES (?,?,?,?)').run(name, desc, ids[admin], at()).lastInsertRowid);
  const all = [admin, ...members];
  all.forEach((m) => db.prepare('INSERT INTO community_members (community_id, user_id, role) VALUES (?,?,?)').run(c, ids[m], m === admin ? 'admin' : 'member'));
  const ann = Number(db.prepare("INSERT INTO conversations (type,name,description,created_by,created_at,community_id,announce) VALUES ('group',?,?,?,?,?,1)").run(`📢 ${name}`, 'Announcements from the community admins', ids[admin], at(), c).lastInsertRowid);
  db.prepare('UPDATE communities SET announce_conv_id = ? WHERE id = ?').run(ann, c);
  all.forEach((m) => insMem.run(ann, ids[m], m === admin ? 'admin' : 'member'));
  insMsg.run(ann, null, 'system', 'Only community admins can send messages here', at());
  for (const [gname, gdesc, gmembers, lines] of groups) {
    const g = Number(db.prepare("INSERT INTO conversations (type,name,description,created_by,created_at,community_id) VALUES ('group',?,?,?,?,?)").run(gname, gdesc, ids[admin], at(), c).lastInsertRowid);
    [admin, ...gmembers].forEach((m) => insMem.run(g, ids[m], m === admin ? 'admin' : 'member'));
    insMsg.run(g, null, 'system', `${admin} created the group "${gname}"`, at());
    for (const [who, text] of lines) insMsg.run(g, ids[who], 'text', text, at());
  }
  return ann;
}
const ann1 = community('Delhi NCR Trekkers', 'Weekend treks, gear swaps and carpools around Delhi & Himachal 🏔️', 'Rohan', ['Diya', 'Kabir', 'Anaya', 'Neel'], [
  ['General', 'Chat about anything trek-related', ['Diya', 'Kabir', 'Anaya'], [['Rohan', 'Welcome everyone! Introduce yourselves 👋'], ['Anaya', 'Hi! Diver turned hiker 🤿⛰️']]],
  ['Gear swap', 'Buy / sell / borrow gear', ['Kabir'], [['Kabir', 'Anyone have a 50L backpack to lend?']]],
]);
insMsg.run(ann1, ids.Rohan, 'text', 'Next trek: Kheerganga, 20th. Sign-ups open in General! 🏕️', at());
community('Book Club Chai', 'One book a month, one long chai-fuelled discussion ☕📚', 'Zoya', ['Meera', 'Sara'], [
  ['This month: The Namesake', 'Spoilers allowed after the 15th', ['Meera', 'Sara'], [['Zoya', 'Chapter 4 wrecked me 😭'], ['Meera', 'Same. Gogol deserved better']]],
]);
community('Indie Music Pune', 'Gigs, jams and playlist swaps 🎸', 'Ishaan', ['Rohan', 'Neel'], [
  ['Gig alerts', 'Post upcoming shows', ['Rohan'], []],
]);
db.exec(`UPDATE members SET last_read_id = (SELECT COALESCE(MAX(id),0) FROM messages m WHERE m.conversation_id = members.conversation_id),
  last_delivered_id = (SELECT COALESCE(MAX(id),0) FROM messages m WHERE m.conversation_id = members.conversation_id)
  WHERE conversation_id IN (SELECT id FROM conversations WHERE community_id IS NOT NULL)`);

console.log(`Seeded ${people.length} users. Log in with e.g. aarav@kiddag.dev / kidda123 and diya@kiddag.dev / kidda123`);

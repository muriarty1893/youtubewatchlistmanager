// Realistic example videos for previews: deterministic per seed, a Turkish/English mix like the
// user's own list. Not used by the extension.

import type { Entry } from '../youtube/types';

const CHANNELS: Array<[name: string, topics: string[]]> = [
  ['Veritasium', ['Why {x} Is Weirder Than You Think', 'The Surprising Physics of {x}', 'How {x} Really Works']],
  ['Kurzgesagt', ['What If {x}?', 'The Most Dangerous {x} in the Universe', '{x} Explained']],
  ['3Blue1Brown', ['But what is {x}?', 'The essence of {x}', 'Visualizing {x}']],
  ['Fireship', ['{x} in 100 Seconds', 'I tried {x} so you don’t have to', '{x} is about to change everything']],
  ['Marques Brownlee', ['{x} Review: Two Steps Forward', 'The Truth About {x}', '{x} Impressions!']],
  ['Lex Fridman', ['{x}: The Future of AI | Lex Fridman Podcast', 'Conversation on {x}']],
  ['Barış Özcan', ['{x} Nasıl Çalışır?', '{x} Hakkında Bilmediğiniz Her Şey', 'Neden {x}?']],
  ['Ruhi Çenet', ['{x}: Türkiye’nin En Gizemli Yeri', '{x} Belgeseli', '{x} İçin Yola Çıktık']],
  ['Kendine Müzisyen', ['{x} Nasıl Yapılır?', '{x} Üzerine']],
  ['Evrim Ağacı', ['{x} Gerçekten Var mı?', '{x}: Bilim Ne Diyor?']],
  ['Joshua Weissman', ['Perfect {x} Every Time', 'Making {x} From Scratch', 'But Cheaper: {x}']],
  ['James Hoffmann', ['The Ultimate {x} Guide', 'Testing {x}', 'I Tried Every {x}']],
  ['Tom Scott', ['The {x} That Nobody Uses', 'Why {x} Is Banned']],
  ['CGP Grey', ['The Trouble With {x}', '{x}: Explained']],
  ['Mark Rober', ['World’s Largest {x}', 'I Built a {x}']],
  ['Computerphile', ['{x} (Explained)', 'How {x} Works - Computerphile']],
  ['ThePrimeagen', ['{x} Is Getting Out of Hand', 'Reacting to {x}']],
  ['Theo - t3.gg', ['{x} changed my mind', 'Stop using {x}']],
  ['Andrew Huberman', ['Master Your {x} | Huberman Lab', 'The Science of {x}']],
  ['Acquired', ['The Story of {x}', '{x}: The Complete History']],
  ['Wendover Productions', ['The Economics of {x}', 'Why {x} Is So Expensive']],
  ['Real Engineering', ['The Insane Engineering of {x}', 'Why {x} Failed']],
  ['Sebastian Lague', ['Coding Adventure: {x}', 'I Tried Making {x}']],
  ['Ali Abdaal', ['How I {x}', 'The {x} System That Changed My Life']],
  ['Kings and Generals', ['{x}: Every Battle', 'The Fall of {x}']],
  ['OverSimplified', ['{x} - OverSimplified (Part 1)', '{x} - OverSimplified (Part 2)']],
  ['Polymatter', ['How {x} Took Over', 'The Real Reason {x}']],
  ['Hasan Can Kaya', ['{x} | Konuşanlar', '{x} Özel']],
  ['Cem Yılmaz', ['{x} | Gösteri', '{x} Sahnesi']],
  ['Yaban TV', ['{x} Avı', 'Doğada {x}']],
  ['Mozart Minds', ['{x} Focus Music', '3 Hours of {x}']],
  ['Lofi Girl', ['{x} radio - beats to relax/study to']],
  ['Linus Tech Tips', ['I Bought the Cheapest {x}', '{x} - Worth It?']],
  ['Steve Mould', ['The Mystery of {x}', 'This {x} Behaves Strangely']],
  ['Physics Girl', ['Can {x} Really Do That?', 'The Physics of {x}']],
  ['Dan Carlin', ['Hardcore History: {x}', '{x} (Full Episode)']],
  ['Ted-Ed', ['The Hidden Life of {x}', 'Why {x} Matters']],
  ['Bilgi Ağacı', ['{x} Hakkında 10 Gerçek', '{x} Neden Önemli?']],
  ['Tarih Kanalı', ['Osmanlı’da {x}', '{x}: Unutulan Tarih']],
  ['Numberphile', ['The {x} Problem - Numberphile', 'A Surprising Fact About {x}']],
];

const TOPICS = [
  'Gravity', 'Black Holes', 'Rust', 'TypeScript', 'Coffee', 'Sourdough', 'Quantum Computing', 'the Ottoman Empire',
  'Kapadokya', 'Göbeklitepe', 'Yapay Zekâ', 'Uyku', 'Kahve', 'Neural Networks', 'Electric Cars', 'Nuclear Fusion',
  'the Roman Empire', 'Linux', 'Chess', 'Espresso', 'Mars', 'Bitcoin', 'Sleep', 'Dopamine', 'Typewriters', 'Bridges',
  'Istanbul', 'Satellites', 'Origami', 'the Internet', 'React', 'Pizza', 'Volcanoes', 'Bees', 'Trains', 'Elevators',
];

/** A small gradient thumbnail as an inline SVG (artifact previews block remote images). */
function svgThumb(hue: number): string {
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 180'>` +
    `<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>` +
    `<stop offset='0' stop-color='hsl(${hue} 70% 58%)'/><stop offset='1' stop-color='hsl(${(hue + 200) % 360} 45% 16%)'/>` +
    `</linearGradient></defs><rect width='320' height='180' fill='url(#g)'/>` +
    `<path d='M146 72 L182 90 L146 108 Z' fill='white' fill-opacity='0.55'/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** mulberry32: small deterministic PRNG */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const AGO_EN: Array<[string, number]> = [['day', 6], ['week', 3], ['month', 11], ['year', 9]];
const AGO_TR: Record<string, string> = { day: 'gün', week: 'hafta', month: 'ay', year: 'yıl' };

export function seedVideos(n: number, seed = 1): { videoIds: string[]; details: Record<string, Partial<Entry>> } {
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
  const between = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const videoIds: string[] = [];
  const details: Record<string, Partial<Entry>> = {};
  const seen = new Set<string>();

  while (videoIds.length < n) {
    let id = '';
    for (let i = 0; i < 11; i++) id += pick([...ID_CHARS]);
    if (seen.has(id)) continue;
    seen.add(id);
    videoIds.push(id);

    if (r() < 0.03) {
      details[id] = { title: r() < 0.5 ? 'Private video' : 'Deleted video', channelName: null, channelId: null, durationSec: null, publishedText: null, available: false };
      continue;
    }
    const [channelName, templates] = pick(CHANNELS);
    const turkish = /[çğıöşüÇĞİÖŞÜ]/.test(channelName) || templates.some((t) => /[çğıöşü]/.test(t));
    const d = r();
    const durationSec = d < 0.02 ? between(15, 59) : d < 0.62 ? between(180, 1500) : d < 0.92 ? between(1501, 5400) : between(5401, 14400);
    const [unit, max] = pick(AGO_EN);
    const count = between(1, max);
    const publishedText = turkish ? `${count} ${AGO_TR[unit]} önce` : `${count} ${unit}${count === 1 ? '' : 's'} ago`;
    details[id] = {
      title: pick(templates).replace('{x}', pick(TOPICS)),
      channelName,
      channelId: `UC${channelName.replace(/\W/g, '').slice(0, 20)}`,
      durationSec,
      isShort: durationSec < 60,
      publishedText,
      progressPct: r() < 0.15 ? between(5, 100) : null,
      thumbnailUrl: svgThumb(between(0, 359)),
      available: true,
    };
  }
  return { videoIds, details };
}

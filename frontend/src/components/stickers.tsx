import { cn } from '@/utils'

/**
 * Stickers and GIFs of the comment box. The keys are the same as in the server (backend/apps/community/stickers.py).
 */

// The first LYDO sticker pack (public/stickers/<key>.svg). It can no longer be chosen; it stays so older comments still show it.
const FIRST_PACK: { title: string; items: [key: string, label: string][] }[] = [
  { title: 'Pagbati at pasasalamat', items: [['mabuhay', 'Mabuhay!'], ['galing', 'Ang galing!'], ['salamat', 'Salamat!'], ['congrats', 'Congrats!'], ['proud', 'Proud!'], ['saludo', 'Saludo!'], ['kumusta', 'Kumusta!'], ['ingat', 'Ingat!']] },
  { title: 'Pamumuno', items: [['lider', 'Lider ka!'], ['plano', 'May plano!'], ['pagkakaisa', 'Pagkakaisa!'], ['inspirasyon', 'Inspirasyon!'], ['tanglaw', 'Tanglaw!']] },
  { title: 'Mga opisyal ng SK', items: [['go_sk', 'Go SK!'], ['opisyal', 'Opisyal!'], ['pulong', 'Pulong na!'], ['resolusyon', 'Resolusyon!'], ['pondo', 'Pondo!'], ['iskedyul', 'Iskedyul!'], ['ulat', 'Ulat!'], ['balita', 'Balita!'], ['bumoto', 'Bumoto!']] },
  { title: 'Mga lider ng organisasyon', items: [['samahan', 'Samahan!'], ['miyembro', 'Miyembro!'], ['proyekto', 'Proyekto!'], ['tulong', 'Tulong!'], ['bayanihan', 'Bayanihan!'], ['sertipiko', 'Sertipiko!']] },
  { title: 'Kabataan', items: [['kabataan', 'Kabataan!'], ['laban', 'Laban!'], ['padayon', 'Padayon!'], ['tara', 'Tara na!'], ['game', 'Game na!'], ['idea', 'Idea!'], ['aral', 'Aral muna!'], ['pasayahan', 'Pasayahan!'], ['chami', 'Chami na!']] },
  { title: 'Buhay-kabataan', items: [['goodluck', 'Good luck!'], ['iskolar', 'Iskolar!'], ['trabaho', 'Trabaho!'], ['kape', 'Kape muna!'], ['tugtog', 'Tugtog!'], ['laro', 'Laro tayo!'], ['pagasa', 'Pag-asa!'], ['pagod', 'Pagod na!']] },
  { title: 'Reaksyon', items: [['puso', 'Puso!'], ['haha', 'Haha!'], ['wow', 'Wow!'], ['okay', 'Okay!'], ['ayos', 'Ayos!'], ['kilig', 'Kilig!'], ['hala', 'Hala!'], ['sayang', 'Sayang!'], ['antok', 'Antok na!'], ['init', 'Ang init!'], ['ulan', 'Umuulan!']] },
]

const OLD_STICKERS = FIRST_PACK.flatMap(sec => sec.items.map(([key, label]) => ({ key, label })))

const names = (pairs: string) => pairs.split('|').map(p => p.split(':') as [string, string])

/** Moving stickers: public/stickers/moving/<name>.webp, sent as "m_<name>". */
export const MOVING_STICKERS = names('haha:Haha|rofl:Rolling with laughter|inlove:In love|hearteyes:Heart eyes|kiss:Kiss|starstruck:Star struck|party:Party|cool:Cool|think:Thinking|cry:Crying|please:Please|angry:Angry|shock:Shocked|sleep:Sleepy|pray:Thank you|clap:Applause|like:Thumbs up|strong:Strong|fire:Fire|heart:Heart|tada:Celebrate|rocket:Rocket|star:Star|wave:Hello|hug:Hug|hundred:One hundred|unicorn:Unicorn|flower:Flower|smile:Smile|sweat:Phew|mindblown:Mind blown|grin:Big smile|beam:Beaming|teary:Teary|disappointed:Disappointed|pensive:Pensive|brokenheart:Broken heart|yum:Yummy|drool:Craving|popcorn:Popcorn|pizza:Pizza|burger:Burger|cake:Cake|coffee:Coffee|confetti:Confetti|balloon:Balloon|trophy:Champion|soccer:Football|basketball:Basketball|dancer:Dancing|nerd:Studying|idea:Idea|writing:Writing|laptop:On the laptop|books:Books|graduate:Graduate|sleepyface:Dozing off|yawn:Yawning|relieved:Resting|moon:Good night|mad:Mad|huff:Huffing|imp:Furious|eyebrow:Really?|dizzy:Dizzy|question:Question|upsidedown:Upside down|confused:Confused')
  .map(([n, label]) => ({ key: `m_${n}`, label }))

/** The sections of the sticker window. `words` are what the search box also understands. */
const CATEGORIES: [name: string, colour: string, cover: string, words: string, stickers: string][] = [
  ['Happy', '#fdcb00', 'grin', 'masaya saya tawa smile laugh', 'haha rofl smile grin beam cool hug sweat wave flower unicorn'],
  ['In Love', '#f44e88', 'inlove', 'mahal kilig puso heart crush', 'inlove hearteyes kiss starstruck heart'],
  ['Sad', '#b8aea4', 'cry', 'malungkot lungkot iyak sorry', 'cry teary disappointed pensive brokenheart please'],
  ['Eating', '#fb8c10', 'yum', 'kain gutom pagkain food meryenda', 'yum drool popcorn pizza burger cake coffee'],
  ['Celebrating', '#95c740', 'party', 'party congrats panalo birthday selebrasyon', 'party tada confetti balloon trophy clap hundred star'],
  ['Active', '#54c7e5', 'soccer', 'laro sports sayaw laban lakas', 'strong rocket fire soccer basketball dancer'],
  ['Working', '#1db996', 'laptop', 'trabaho aral study school gawa', 'nerd idea writing laptop books graduate like pray'],
  ['Sleepy', '#ad8cc2', 'sleep', 'antok tulog pagod tired night', 'sleep sleepyface yawn relieved moon'],
  ['Angry', '#f0604f', 'angry', 'galit inis asar mad', 'angry mad huff imp'],
  ['Confused', '#c58b45', 'think', 'lito isip ewan bakit what shocked gulat', 'think eyebrow dizzy question upsidedown confused shock mindblown'],
]
export const STICKER_CATEGORIES = CATEGORIES.map(([name, colour, cover, words, list]) => ({
  name, colour, cover: `m_${cover}`, words: `${name} ${words}`.toLowerCase(),
  stickers: list.split(' ').map(n => MOVING_STICKERS.find(s => s.key === `m_${n}`)!),
}))

/** Stickers whose name or section matches what was typed. */
export function searchStickers(typed: string) {
  const wanted = typed.trim().toLowerCase()
  const found = new Map<string, { key: string; label: string }>()
  for (const category of STICKER_CATEGORIES) {
    const whole = category.words.split(' ').some(w => w.startsWith(wanted)) || category.name.toLowerCase().startsWith(wanted)
    for (const s of category.stickers) if (whole || s.label.toLowerCase().includes(wanted)) found.set(s.key, s)
  }
  return [...found.values()]
}

/** GIFs: public/gifs/<name>.webp, sent as "gif_<name>". */
export const GIFS = names('congrats:Congrats!|salamat:Salamat!|goodjob:Good job!|laban:Laban!|birthday:Happy birthday!|tara:Tara na!|haha:Hahaha|wow:Wow!|love:Love it!|morning:Good morning!|goodluck:Good luck!|yes:Yes!|sad:Huhu...|night:Good night!|welcome:Welcome!|fire:Ang init!')
  .map(([n, label]) => ({ key: `gif_${n}`, label }))

// avatar stickers: the sender's own profile picture, with a moving emoji and a few words around it
const AVATAR_STYLES: [name: string, label: string, emoji: string, from: string, to: string][] = [
  ['hello', 'Hello!', 'wave', '#0ea5e9', '#0038a8'], ['love', 'Love this!', 'heart', '#fb7185', '#be123c'], ['haha', 'Hahaha!', 'rofl', '#fcd116', '#b45309'],
  ['congrats', 'Congrats!', 'tada', '#8b5cf6', '#0038a8'], ['salamat', 'Salamat!', 'pray', '#fb923c', '#c2410c'], ['laban', 'Laban!', 'strong', '#f43f5e', '#7a0916'],
  ['wow', 'Wow!', 'starstruck', '#6366f1', '#4c1d95'], ['sad', 'Huhu...', 'cry', '#64748b', '#1e3a8a'], ['party', 'Party time!', 'party', '#ec4899', '#7c3aed'],
  ['goodluck', 'Good luck!', 'star', '#14b8a6', '#065f46'], ['agree', 'Agree!', 'like', '#3b82f6', '#1e40af'], ['proud', 'So proud!', 'hundred', '#ef4444', '#111827'],
]
export const AVATAR_STICKERS = AVATAR_STYLES.map(([n, label]) => ({ key: `av_${n}`, label }))

export const stickerSrc = (key: string) =>
  key.startsWith('gif_') ? `/gifs/${key.slice(4)}.webp` : key.startsWith('m_') ? `/stickers/moving/${key.slice(2)}.webp` : `/stickers/${key}.svg`

const labelFor = (key: string) => [...OLD_STICKERS, ...MOVING_STICKERS, ...GIFS, ...AVATAR_STICKERS].find(s => s.key === key)?.label || 'Sticker'

export function AvatarSticker({ stickerKey, avatar, name, className }: { stickerKey: string; avatar?: string | null; name?: string; className?: string }) {
  const [, label, emoji, from, to] = AVATAR_STYLES.find(s => `av_${s[0]}` === stickerKey) ?? AVATAR_STYLES[0]
  return (
    <span role="img" aria-label={`${label} (avatar sticker)`} title={label} className={cn('av-sticker relative inline-block shrink-0 select-none', className, !/(^| )w-/.test(className ?? '') && 'h-28 w-28')}>
      <span className="av-face absolute left-[10%] top-[2%] h-[76%] w-[76%] rounded-full p-[4%] shadow-lg" style={{ background: `linear-gradient(140deg, ${from}, ${to})` }}>
        <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border-2 border-white bg-primary-100 text-2xl font-extrabold text-primary-700">
          {avatar ? <img src={avatar} alt="" className="h-full w-full object-cover" /> : (name?.[0] ?? '?')}
        </span>
      </span>
      <img src={stickerSrc(`m_${emoji}`)} alt="" loading="lazy" draggable={false} className="absolute right-[-4%] top-[44%] h-[42%] w-[42%] drop-shadow" />
      <span className="absolute bottom-0 left-1/2 -translate-x-1/2 -rotate-3 whitespace-nowrap rounded-full border-2 border-white px-1.5 text-[10px] font-extrabold uppercase leading-4 text-white shadow" style={{ background: `linear-gradient(90deg, ${to}, ${from})` }}>{label}</span>
    </span>
  )
}

/** A sticker or GIF as it shows inside a comment. `avatar` and `name` belong to whoever sent it (for avatar stickers). */
export function StickerImage({ stickerKey, label, avatar, name, className }: { stickerKey: string; label?: string; avatar?: string | null; name?: string; className?: string }) {
  if (stickerKey.startsWith('av_')) return <AvatarSticker stickerKey={stickerKey} avatar={avatar} name={name} className={cn('block', className)} />
  const alt = label || labelFor(stickerKey)
  const gif = stickerKey.startsWith('gif_')
  return <img src={stickerSrc(stickerKey)} alt={alt} title={alt} loading="lazy" draggable={false}
    className={cn('select-none', gif && 'block aspect-[14/9] max-w-full rounded-xl object-cover', className, !/(^| )w-/.test(className ?? '') && (gif ? 'w-56' : 'h-24 w-24'))} />
}

/** The send icon of the comment box: a rounded blue paper plane. */
export function SendIcon({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M4.2 3.6h15.6c1.5 0 2.45 1.6 1.7 2.9l-7.8 13.9c-.82 1.46-2.98 1.22-3.45-.38l-1.7-5.76 6.02-4.1c.62-.42.1-1.37-.6-1.1l-6.74 2.62-4.28-4.7C1.82 5.7 2.7 3.6 4.2 3.6Z" />
    </svg>
  )
}

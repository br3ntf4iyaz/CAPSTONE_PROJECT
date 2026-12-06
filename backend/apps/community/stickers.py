"""The stickers and GIFs a member can send in a comment instead of text.

A sticker is stored by its key only. The pictures live in the frontend (frontend/public/stickers/<key>.svg), so nothing is
fetched from a third party and nobody can send a picture that is not in this list.
"""
# The first, still LYDO sticker pack. It can no longer be sent; it is kept so that comments already carrying one still show it.
STICKERS = {
    'mabuhay': 'Mabuhay!', 'galing': 'Ang galing!', 'salamat': 'Salamat!', 'congrats': 'Congrats!',
    'laban': 'Laban!', 'tara': 'Tara na!', 'padayon': 'Padayon!', 'go_sk': 'Go SK!',
    'puso': 'Puso!', 'haha': 'Haha!', 'wow': 'Wow!', 'okay': 'Okay!',
    'ingat': 'Ingat!', 'kumusta': 'Kumusta!', 'chami': 'Chami na!', 'sayang': 'Sayang!',
    # second batch
    'bayanihan': 'Bayanihan!', 'pasayahan': 'Pasayahan!', 'kabataan': 'Kabataan!', 'proud': 'Proud!',
    'idea': 'Idea!', 'aral': 'Aral muna!', 'ayos': 'Ayos!', 'hala': 'Hala!',
    'kilig': 'Kilig!', 'antok': 'Antok na!', 'init': 'Ang init!', 'ulan': 'Umuulan!',
    'saludo': 'Saludo!', 'bumoto': 'Bumoto!', 'balita': 'Balita!', 'game': 'Game na!',
    # third batch: leadership, SK officials, youth organization leaders, everyday life of the youth
    'lider': 'Lider ka!', 'plano': 'May plano!', 'pagkakaisa': 'Pagkakaisa!', 'inspirasyon': 'Inspirasyon!', 'tanglaw': 'Tanglaw!',
    'opisyal': 'Opisyal!', 'pondo': 'Pondo!', 'resolusyon': 'Resolusyon!', 'pulong': 'Pulong na!', 'iskedyul': 'Iskedyul!', 'ulat': 'Ulat!',
    'samahan': 'Samahan!', 'miyembro': 'Miyembro!', 'proyekto': 'Proyekto!', 'tulong': 'Tulong!', 'sertipiko': 'Sertipiko!',
    'goodluck': 'Good luck!', 'iskolar': 'Iskolar!', 'trabaho': 'Trabaho!', 'kape': 'Kape muna!', 'tugtog': 'Tugtog!', 'laro': 'Laro tayo!',
    'pagod': 'Pagod na!', 'pagasa': 'Pag-asa!',
}


# Moving stickers (frontend/public/stickers/moving/<name>.webp, key "m_<name>").
MOVING = {
    'haha': 'Haha', 'rofl': 'Rolling with laughter', 'inlove': 'In love', 'hearteyes': 'Heart eyes', 'kiss': 'Kiss', 'starstruck': 'Star struck',
    'party': 'Party', 'cool': 'Cool', 'think': 'Thinking', 'cry': 'Crying', 'please': 'Please', 'angry': 'Angry', 'shock': 'Shocked', 'sleep': 'Sleepy',
    'pray': 'Thank you', 'clap': 'Applause', 'like': 'Thumbs up', 'strong': 'Strong', 'fire': 'Fire', 'heart': 'Heart', 'tada': 'Celebrate',
    'rocket': 'Rocket', 'star': 'Star', 'wave': 'Hello', 'hug': 'Hug', 'hundred': 'One hundred', 'unicorn': 'Unicorn', 'flower': 'Flower',
    'smile': 'Smile', 'sweat': 'Phew', 'mindblown': 'Mind blown',
    'grin': 'Big smile', 'beam': 'Beaming', 'teary': 'Teary', 'disappointed': 'Disappointed', 'pensive': 'Pensive', 'brokenheart': 'Broken heart',
    'yum': 'Yummy', 'drool': 'Craving', 'popcorn': 'Popcorn', 'pizza': 'Pizza', 'burger': 'Burger', 'cake': 'Cake', 'coffee': 'Coffee',
    'confetti': 'Confetti', 'balloon': 'Balloon', 'trophy': 'Champion', 'soccer': 'Football', 'basketball': 'Basketball', 'dancer': 'Dancing',
    'nerd': 'Studying', 'idea': 'Idea', 'writing': 'Writing', 'laptop': 'On the laptop', 'books': 'Books', 'graduate': 'Graduate',
    'sleepyface': 'Dozing off', 'yawn': 'Yawning', 'relieved': 'Resting', 'moon': 'Good night', 'mad': 'Mad', 'huff': 'Huffing', 'imp': 'Furious',
    'eyebrow': 'Really?', 'dizzy': 'Dizzy', 'question': 'Question', 'upsidedown': 'Upside down', 'confused': 'Confused',
}
# GIFs (frontend/public/gifs/<name>.webp, key "gif_<name>").
GIFS = {
    'congrats': 'Congrats!', 'salamat': 'Salamat!', 'goodjob': 'Good job!', 'laban': 'Laban!', 'birthday': 'Happy birthday!', 'tara': 'Tara na!',
    'haha': 'Hahaha', 'wow': 'Wow!', 'love': 'Love it!', 'morning': 'Good morning!', 'goodluck': 'Good luck!', 'yes': 'Yes!', 'sad': 'Huhu...',
    'night': 'Good night!', 'welcome': 'Welcome!', 'fire': 'Ang init!',
}
# Avatar stickers: drawn on the screen around the profile picture of the person who sends one (key "av_<name>").
AVATAR = {
    'hello': 'Hello!', 'love': 'Love this!', 'haha': 'Hahaha!', 'congrats': 'Congrats!', 'salamat': 'Salamat!', 'laban': 'Laban!',
    'wow': 'Wow!', 'sad': 'Huhu...', 'party': 'Party time!', 'goodluck': 'Good luck!', 'agree': 'Agree!', 'proud': 'So proud!',
}

# what can be sent today, and every key a comment may already carry
SENDABLE = {**{f'm_{k}': v for k, v in MOVING.items()}, **{f'gif_{k}': v for k, v in GIFS.items()}, **{f'av_{k}': v for k, v in AVATAR.items()}}
ALL = {**STICKERS, **SENDABLE}


def label_of(key: str) -> str:
    return ALL.get(key, '')


def kind_of(key: str) -> str:
    return 'GIF' if key.startswith('gif_') else 'sticker'

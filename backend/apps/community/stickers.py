"""The LYDO sticker pack: the stickers a member can send in a comment instead of text.

A sticker is stored by its key only. The pictures live in the frontend (frontend/public/stickers/<key>.svg), so nothing is
fetched from a third party and nobody can send a picture that is not in this list.
"""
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


def label_of(key: str) -> str:
    return STICKERS.get(key, '')

"""How a retrieved record is written: dates, source lines and safe links."""
import re

from django.utils import timezone


def say(q, tagalog, english):
    return tagalog if q.tagalog else english


def plain(value, limit=None):
    """Text from the database, without characters that would turn into formatting or links."""
    t = re.sub(r'<[^>]+>', ' ', str(value or ''))
    t = ' '.join(t.replace('[', '(').replace(']', ')').replace('*', '').replace('`', '').split())
    if limit and len(t) > limit:
        t = t[: limit - 1].rstrip() + '…'
    return t


def day(value):
    if not value:
        return ''
    if hasattr(value, 'hour'):
        value = timezone.localtime(value)
    return f'{value.strftime("%B")} {value.day}, {value.year}'


def moment(value):
    local = timezone.localtime(value)
    return f'{day(value)}, {local.strftime("%I:%M %p").lstrip("0")}'


def link(label, url):
    """A link to a page of the portal, or an outside address kept in a record; anything else is left out."""
    url = (url or '').strip()
    if not re.match(r'^(/(?!/)|https?://)[^\s()<>]*$', url):
        return ''
    return f'[{plain(label)}]({url})'


def source(q, module, records=(), page=None):
    lines = [f'Source: LYDOP {module}']
    stamps = [getattr(r, 'updated_at', None) or getattr(r, 'created_at', None) for r in records]
    stamps = [s for s in stamps if s]
    if stamps:
        lines.append(f'{say(q, "Huling na-update", "Last updated")}: {day(max(stamps))}')
    if page:
        lines.append(link(say(q, f'Buksan ang {page[0]}', f'Open {page[0]}'), page[1]))
    return '\n'.join(x for x in lines if x)


def join(*parts):
    return '\n\n'.join(p for p in parts if p)

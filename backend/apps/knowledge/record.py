"""One shape for information from any module. The records themselves stay in their own tables; this is only how they are read."""
import datetime as dt
from dataclasses import asdict, dataclass, field

from django.utils import timezone


def as_date(value):
    if value is None or value == '':
        return None
    if isinstance(value, dt.datetime):
        return timezone.localtime(value).date()
    return value


@dataclass
class Record:
    id: str
    source: str
    source_label: str
    title: str
    reference: str                      # the original row, as app.Model:pk
    description: str = ''
    content: dict = field(default_factory=dict)   # the public (or permitted) details, as the module keeps them
    category: str = ''
    barangay: str = ''
    publication_status: str = 'published'
    verification_status: str = 'not_recorded'
    status: str = ''                    # open, expired, upcoming, current, previous ...
    created_at: object = None           # when it was entered into LYDOP
    updated_at: object = None
    effective_from: object = None       # when it applies, only if that was recorded
    effective_to: object = None
    date_basis: str = 'effective'       # effective | recorded (SK history, real start unknown) | posted (only the posting date is known)
    term: str = ''
    access: str = 'public'              # public | members | restricted
    url: str = ''                       # the page of the portal

    def span(self):
        """(first day, last day or None while it still runs) used to answer questions about a year or a date range."""
        start = as_date(self.effective_from) or as_date(self.created_at)
        return start, as_date(self.effective_to)

    def overlaps(self, first, last):
        start, end = self.span()
        if start is not None and start > last:
            return False
        return end is None or end >= first

    def as_dict(self):
        data = asdict(self)
        for key in ('created_at', 'updated_at', 'effective_from', 'effective_to'):
            if data[key] is not None:
                data[key] = data[key].isoformat()
        start, _end = self.span()
        data['years'] = [] if start is None else list(range(start.year, (self.span()[1] or timezone.localdate()).year + 1)) or [start.year]
        return data

"""Add a few youth and student organizations of Lucena City, as demo entries, so the directory is not empty while the system is built.

Each one below was found on a public web page that was OPENED and READ (see `source`). Only what that page says is written. No officers,
contact numbers, emails or registration numbers are invented, and none is marked as registered with LYDO. All are "Not Yet Registered":
LYDO must confirm them. LYDO can confirm, edit or delete them in Admin, Youth Organizations.

The three Rotaract clubs added in an earlier version could not be confirmed (their source pages did not open). This command removes
them, but only while nobody has edited them.

Safe to run again.

    python manage.py add_public_orgs
"""
from django.core.management.base import BaseCommand

from apps.youth_orgs.models import YouthOrganization, ensure_default_requirements

DEMO_NOTE = ('Added for the system demo from a public web page (see the source link). Not yet confirmed by LYDO: confirm the name, officers and '
             'contact details with the organization, then set the registration category. Edit or delete this entry freely.')

SLSU = 'https://www.slsu.edu.ph/accredited-student-organizations/'
LUZONIAN = 'https://theluzonian.press/ucsc-kny-lucena-create-donation-drive-for-kristine-victims/'

ORGS = [
    dict(
        name='Supreme Student Council - SLSU Lucena Campus',
        classification='school_based', sub_classification='youth_org',
        description='The Supreme Student Council of the Lucena Campus of Southern Luzon State University (SLSU). It is listed among the accredited student organizations of SLSU.',
        how_to_join='A student council is joined through the school: ask the SLSU Lucena Campus student affairs office about its elections and membership.',
        accepting_members=False,  # student council seats are filled by election, so it is not recruiting members
        accent='emerald',
        source=SLSU,
    ),
    dict(
        name='University Collegiate Student Council - MSEUF',
        classification='school_based', sub_classification='youth_org',
        description=('The University Collegiate Student Council (UCSC) of Manuel S. Enverga University Foundation (MSEUF). Its office is in the '
                     'Office of Student Affairs and Services building of the university. In October 2024 it joined a donation drive for the victims of '
                     'Severe Tropical Storm Kristine.'),
        how_to_join='A student council is joined through the school: ask the MSEUF Office of Student Affairs and Services about its elections and membership.',
        accepting_members=False,
        accent='rose',
        source=LUZONIAN,
    ),
    dict(
        name='Kaya Natin! Youth - Lucena',
        classification='community_based', sub_classification='youth_org',
        description=('The Lucena chapter of Kaya Natin! Youth (KNY). In October 2024 it teamed up with the '
                     'MSEUF student council to collect in-kind donations for the victims of Severe Tropical Storm Kristine, and it also took donations online.'),
        how_to_join='Demo listing: use the button below to apply for membership in LYDOP.',
        application_mode='in_app',  # the one demo club that takes applications inside LYDOP, so the join flow can be shown
        accepting_members=True,  # open for the demo: the system is not in real use yet
        accent='amber',
        source=LUZONIAN,
    ),
]

# how the two descriptions were first written, replaced only while an entry still has exactly this text
FIRST_DESCRIPTIONS = {
    'University Collegiate Student Council - MSEUF': ('The University Collegiate Student Council (UCSC) of Manuel S. Enverga University Foundation (MSEUF). In October 2024, together with '
                                                      'Kaya Natin! Youth - Lucena, it ran an in-kind donation drive for the victims of Severe Tropical Storm Kristine.'),
    'Kaya Natin! Youth - Lucena': ('The Lucena chapter of Kaya Natin! Youth (KNY). In October 2024, together with the University Collegiate Student Council of MSEUF, '
                                   'it ran an in-kind donation drive for the victims of Severe Tropical Storm Kristine.'),
}

# what the Kaya Natin! entry said while it was contact-only: switched to applying in LYDOP only while still exactly this
KNY_CONTACT_HOW = 'Demo listing: to join, contact the organization directly, or ask the LYDO office to guide you to it.'

# the clubs this command added before, which could not be confirmed. They are removed only while untouched.
UNVERIFIED = ['Rotaract Club of Lucena South', 'Rotaract Club of Metro Lucena', 'Rotaract Club of Lucena Promenade']
UNVERIFIED_MARKS = ('Added from public sources for the system demo.', 'Added for the system demo. NOT verified')


class Command(BaseCommand):
    help = 'Retired: these listings were not confirmed by LYDO. Use seed_demo_orgs instead.'

    def handle(self, *args, **opts):
        self.stdout.write('This command no longer adds organizations. Organizations are registered by their leaders and verified by LYDO. '
                          'For the thesis demonstration use: python manage.py seed_demo_orgs --yes')

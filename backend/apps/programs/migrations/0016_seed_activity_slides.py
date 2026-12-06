"""The five activities that were written into the website (the home slider and News & Updates) become slides of the admin.

After this, "Featured Posts > Activity Slides" is the one place that holds them: the home slider and the News & Updates page both read it.
It does nothing when LYDO already made slides of its own, and it only adds a slide whose picture it can find in the repository.
"""
import os
import sys

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import migrations

SLIDES = [
    {
        "order": 0,
        "image": "/images/activities/youth-training.jpg",
        "tag_type": "lydo_program",
        "title": "Barangay-Level Youth Training & Orientation",
        "description": "Empowering youth across Lucena City barangays through skills training, rights awareness, and community engagement activities organized by LYDO.",
        "body": "The Local Youth Development Office (LYDO) regularly conducts barangay-level youth training and orientation programs across all barangays of Lucena City.\n\nThese sessions aim to equip young Lucenahins with essential life skills, awareness of their rights and responsibilities, and practical knowledge about community engagement and governance.\n\nTopics covered include youth leadership, SK roles and responsibilities, community-based project planning, and mental health awareness. Participants receive certificates of completion and are encouraged to cascade their learnings to fellow youth in their communities.\n\nThe program is open to all registered youth aged 15–30 residing in Lucena City.",
        "organizer": "Local Youth Development Office"
    },
    {
        "order": 1,
        "image": "/images/activities/heritage-tour.jpg",
        "tag_type": "sk_activity",
        "title": "Heritage & Cultural Immersion Tour",
        "description": "SK youth leaders explore Lucena City history and culture through guided museum visits.",
        "body": "The Sangguniang Kabataan Federation of Lucena City organizes Heritage and Cultural Immersion Tours as part of its commitment to instilling pride and awareness of local history among the youth.\n\nParticipants visit key historical landmarks and museums in Lucena City and the surrounding Quezon Province, guided by local historians and cultural advocates.\n\nThe tour covers the rich heritage of Lucena as a major city in Quezon Province — from its role during the Philippine Revolution to its present-day cultural identity. SK officers lead their fellow youth in reflection activities and community storytelling sessions after each tour.",
        "organizer": "Sangguniang Kabataan Federation"
    },
    {
        "order": 2,
        "image": "/images/activities/palarong-pinoy.jpg",
        "tag_type": "community_event",
        "title": "Palarong Pinoy — Car-Free Sunday",
        "description": "Celebrating Filipino traditional games every Car-Free Sunday on Quezon Avenue, in partnership with LYDO.",
        "body": "Every Car-Free Sunday along Quezon Avenue, LYDO and the City Government of Lucena bring back the spirit of Filipino traditional games through Palarong Pinoy.\n\nThe event features beloved childhood games such as patintero, sipa, piko, tumbang preso, luksong tinik, and many more. Families, children, and youth from all barangays are welcome to join.\n\nPalarong Pinoy serves as both a recreational and cultural preservation activity — keeping Filipino traditions alive while promoting physical activity, community bonding, and a sense of shared identity among Lucena youth.",
        "organizer": "LYDO & City Government of Lucena"
    },
    {
        "order": 3,
        "image": "/images/activities/lydc-meeting-1.jpg",
        "tag_type": "lydo_assembly",
        "title": "LYDC 4th Quarterly Meeting & LYORP General Assembly",
        "description": "City youth leaders gathered at Lucena City Government Complex for the quarterly LYDC meeting.",
        "body": "The Lucena Youth Development Council (LYDC) holds quarterly meetings to assess the status of youth programs, discuss pressing concerns of Lucena youth, and align plans with the City Government.\n\nThe 4th Quarterly Meeting brought together SK chairpersons and federation officers from all 33 barangays of Lucena City, alongside representatives from registered youth organizations.\n\nKey agenda items included the review of annual accomplishment reports, endorsement of new youth programs for the coming year, and the planning of the LYORP General Assembly. The meeting was presided over by the City Youth Development Officer and attended by the City Mayor's representative.",
        "organizer": "Lucena Youth Development Council"
    },
    {
        "order": 4,
        "image": "/images/activities/lydc-meeting-2.jpg",
        "tag_type": "lydo_assembly",
        "title": "LYORP General Assembly cum Logo Making Contest",
        "description": "Youth organizations across Lucena City converged for the LYORP General Assembly, fostering collaboration and youth governance.",
        "body": "The Lucena Youth Organizations and Registered Programs (LYORP) General Assembly brought together youth organizations from across Lucena City for a day of collaboration, recognition, and creative expression.\n\nAlongside the assembly proper — which covered updates on accreditation, compliance requirements, and upcoming city-wide youth programs — a Logo Making Contest was held to give youth artists the opportunity to design the official LYORP emblem.\n\nThe event highlighted the importance of unity among Lucena's diverse youth groups and reinforced their shared commitment to participatory governance and community service. Winning logo designs were recognized and will be used in official LYORP communications.",
        "organizer": "Lucena Youth Development Council"
    }
]


def seed(apps, schema_editor):
    if 'test' in sys.argv[1:2]:
        return   # building the database for the tests must not copy pictures into the media folder; the tests call create_slides themselves
    create_slides(apps)


def create_slides(apps):
    FeaturedSlide = apps.get_model('programs', 'FeaturedSlide')
    if FeaturedSlide.objects.exists():
        return
    public = os.path.join(os.path.dirname(str(settings.BASE_DIR)), 'frontend', 'public')
    for s in SLIDES:
        path = os.path.join(public, *s['image'].strip('/').split('/'))
        if not os.path.exists(path):
            continue   # no picture, no slide: a slide without its picture would show as a broken card
        slide = FeaturedSlide(title=s['title'], description=s['description'], body=s['body'], organizer=s['organizer'],
                              tag_type=s['tag_type'], order=s['order'], is_active=True)
        with open(path, 'rb') as handle:
            slide.image.save(os.path.basename(path), ContentFile(handle.read()), save=False)
        slide.save()


class Migration(migrations.Migration):
    dependencies = [('programs', '0015_featuredslide_body')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]

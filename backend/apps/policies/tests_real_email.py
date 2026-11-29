import importlib

from django.apps import apps
from django.test import TestCase

from apps.policies.models import PolicyDocument


class RealEmailMigrationTests(TestCase):
    def test_old_contact_emails_are_replaced_in_saved_policies(self):
        PolicyDocument.objects.create(slug='terms', title='T', content='Write to lydo@lucenacity.gov.ph or lydo@lucena.gov.ph.', version=3)
        importlib.import_module('apps.policies.migrations.0002_real_lydo_email').use_real_email(apps, None)
        doc = PolicyDocument.objects.get(slug='terms')
        self.assertEqual(doc.content, 'Write to lydolucenacity@gmail.com or lydolucenacity@gmail.com.')
        self.assertEqual(doc.version, 3)   # nobody has to accept the policy again


    def test_contact_blanks_are_filled(self):
        PolicyDocument.objects.create(
            slug='privacy', title='P', version=2,
            content='Data protection officer / privacy contact: [to be completed by LYDO]. General contact: lydolucenacity@gmail.com.\n'
                    'Questions: [LYDO contact details to be confirmed], or email lydolucenacity@gmail.com.\n'
                    'Retention periods: [to be completed by LYDO].')
        importlib.import_module('apps.policies.migrations.0003_fill_contact_blanks').fill(apps, None)
        text = PolicyDocument.objects.get(slug='privacy').content
        self.assertIn('Privacy contact: LYDO, at lydolucenacity@gmail.com.', text)
        self.assertIn('Questions: contact LYDO at lydolucenacity@gmail.com.', text)
        self.assertIn('[to be completed by LYDO]', text)   # the retention period is a real decision of LYDO: it is not invented

from rest_framework.test import APITestCase

from apps.accounts.models import User

from .models import YouthProgram


class PublicProgramDetailTests(APITestCase):
    def test_the_submitter_is_shown_to_lydo_only(self):
        sk = User.objects.create_user(email='tmp.sk@example.com', password='Tmp-Audit-5521!', role='youth')
        admin = User.objects.create_user(email='tmp.admin@example.com', password='Tmp-Audit-5521!', role='lgu_admin')
        program = YouthProgram.objects.create(title='Clean Drive', category='environment', submitter_type='sk', description='x', submitted_by=sk, is_published=True)
        url = f'/api/programs/{program.pk}/'
        for user in (None, sk):
            self.client.force_authenticate(user)
            data = self.client.get(url).data
            self.assertEqual(data['title'], 'Clean Drive')
            self.assertNotIn('submitted_by_email', data)
            self.assertNotIn('submitted_by', data)
        self.client.force_authenticate(admin)
        self.assertEqual(self.client.get(url).data['submitted_by_email'], 'tmp.sk@example.com')

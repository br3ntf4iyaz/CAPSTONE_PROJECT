from django.core import mail
from django.core.cache import cache
from rest_framework.test import APITestCase

from apps.accounts.models import AuditLog, PasswordResetToken, User

PW = 'Tmp-Audit-5521!'


class SignInTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(email='juan@example.com', password=PW, username='juan.cruz', is_email_verified=True)

    def login(self, identifier, password=PW):
        return self.client.post('/api/auth/login/', {'email': identifier, 'password': password}, format='json')

    def test_email_or_username_in_any_case(self):
        for identifier in ('juan@example.com', 'JUAN@Example.com', 'juan.cruz', 'Juan.Cruz'):
            r = self.login(identifier)
            self.assertEqual(r.status_code, 200, (identifier, r.data))
            self.assertEqual(r.data['user']['username'], 'juan.cruz')

    def test_a_wrong_password_and_an_unknown_name_look_the_same(self):
        User.objects.create_user(email='new@example.com', password=PW, username='newbie')   # not verified yet
        answers = {(r.status_code, str(r.data['detail'])) for r in (
            self.login('juan.cruz', 'wrong'), self.login('nobody', 'wrong'), self.login('nobody@example.com', 'wrong'),
            self.login('newbie', 'wrong'), self.login('new@example.com', 'wrong'))}
        self.assertEqual(len(answers), 1, answers)
        r = self.login('newbie')
        self.assertEqual((r.status_code, r.data['code']), (403, 'email_not_verified'))

    def test_username_rules(self):
        self.client.force_authenticate(User.objects.create_user(email='b@example.com', password=PW, is_email_verified=True))
        for bad in ('ab_1', 'abcdefghijklmnopqrstu_1', 'mjay13', 'mjay_', 'mjay__13', 'mjay_13a', 'mj ay_1', '13_mjay', 'a@b.com', 'JUAN.CRUZ', '\u00f1ino_1'):
            r = self.client.patch('/api/auth/me/', {'username': bad}, format='json')
            self.assertEqual(r.status_code, 400, bad)
        r = self.client.patch('/api/auth/me/', {'username': 'Pedro_1'}, format='json')
        self.assertEqual((r.status_code, r.data['username']), (200, 'pedro_1'))
        r = self.client.patch('/api/auth/me/', {'username': ''}, format='json')
        self.assertEqual((r.status_code, r.data['username']), (200, None))
        r = self.client.patch('/api/auth/me/', {'first_name': 'B', 'must_change_password': True, 'email': 'x@example.com'}, format='json')
        self.assertEqual((r.data['must_change_password'], r.data['email']), (False, 'b@example.com'))


class AdminAccountTests(APITestCase):
    def setUp(self):
        cache.clear()
        make = lambda email, role, **kw: User.objects.create_user(email=email, password=PW, role=role, is_email_verified=True, **kw)
        self.youth = make('y@example.com', 'youth', username='youthy')
        self.other = make('o@example.com', 'youth')
        self.admin = make('a@example.com', 'lgu_admin')
        self.admin2 = make('a2@example.com', 'lgu_admin')
        self.boss = make('s@example.com', 'super_admin')

    def url(self, user, tail=''):
        return f'/api/auth/admin/users/{user.pk}/{tail}'

    def reset(self, target, **body):
        return self.client.post(self.url(target, 'reset-password/'), body, format='json')

    def test_no_password_or_hash_is_ever_returned(self):
        self.client.force_authenticate(self.boss)
        for data in (self.client.get(self.url(self.youth)).data, self.client.get('/api/auth/me/').data):
            self.assertNotIn('password', data)
            self.assertNotIn('pbkdf2', str(data))

    def test_edit_email(self):
        PasswordResetToken.objects.create(user=self.youth)
        self.client.force_authenticate(self.admin)
        r = self.client.patch(self.url(self.youth), {'email': 'O@Example.com'}, format='json')
        self.assertEqual(r.status_code, 400, r.data)
        self.assertEqual(self.client.patch(self.url(self.youth), {'email': 'not-an-email'}, format='json').status_code, 400)
        r = self.client.patch(self.url(self.youth), {'email': 'Fresh@Example.com', 'username': 'youthy'}, format='json')
        self.assertEqual((r.status_code, r.data['email']), (200, 'fresh@example.com'), r.data)
        self.assertFalse(PasswordResetToken.objects.filter(user=self.youth).exists())
        log = AuditLog.objects.get(action='user_email_changed')
        self.assertEqual((log.user, log.details['from']), (self.admin, 'y@example.com'))
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post('/api/auth/login/', {'email': 'fresh@example.com', 'password': PW}).status_code, 200)

    def test_only_a_super_admin_changes_staff_sign_in(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.patch(self.url(self.admin2), {'email': 'taken@example.com'}, format='json').status_code, 400)
        self.assertEqual(self.reset(self.admin2, method='temporary').status_code, 403)
        self.assertEqual(self.reset(self.boss, method='temporary').status_code, 403)
        self.assertEqual(self.reset(self.admin, method='temporary').status_code, 403)   # not your own
        self.assertEqual(self.client.patch(self.url(self.admin), {'username': 'boss_7'}, format='json').status_code, 200)
        self.client.force_authenticate(self.boss)
        self.assertEqual(self.reset(self.admin2, method='temporary').status_code, 200)

    def test_youth_cannot_reset_anyone(self):
        self.client.force_authenticate(self.other)
        self.assertEqual(self.reset(self.youth, method='temporary').status_code, 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.reset(self.youth, method='temporary').status_code, 401)

    def test_temporary_password_must_be_replaced(self):
        old = self.client.post('/api/auth/login/', {'email': 'y@example.com', 'password': PW}).data
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.reset(self.youth, method='temporary', password='short').status_code, 400)
        r = self.reset(self.youth, method='temporary')
        self.assertEqual(r.status_code, 200, r.data)
        temp = r.data['temporary_password']
        log = AuditLog.objects.get(action='user_password_reset')
        self.assertNotIn(temp, str(log.details))
        self.youth.refresh_from_db()
        self.assertTrue(self.youth.must_change_password)
        self.assertNotIn(temp, self.youth.password)
        self.client.force_authenticate(None)
        # the old session cannot be renewed
        self.assertEqual(self.client.post('/api/auth/token/refresh/', {'refresh': old['refresh']}).status_code, 401)
        self.assertEqual(self.client.post('/api/auth/login/', {'email': 'youthy', 'password': PW}).status_code, 401)
        signed = self.client.post('/api/auth/login/', {'email': 'youthy', 'password': temp})
        self.assertEqual(signed.status_code, 200, signed.data)
        self.assertTrue(signed.data['user']['must_change_password'])
        self.client.credentials(HTTP_AUTHORIZATION='Bearer ' + signed.data['access'])
        blocked = self.client.get('/api/notifications/')
        self.assertEqual((blocked.status_code, blocked.data['code']), (403, 'password_change_required'))
        self.assertEqual(self.client.patch('/api/auth/me/', {'first_name': 'Z'}, format='json').status_code, 403)
        self.assertEqual(self.client.get('/api/auth/me/').status_code, 200)
        same = {'old_password': temp, 'new_password': temp, 'new_password2': temp}
        self.assertEqual(self.client.post('/api/auth/me/change-password/', same, format='json').status_code, 400)
        new = {'old_password': temp, 'new_password': 'Mine-Own-7788!', 'new_password2': 'Mine-Own-7788!'}
        self.assertEqual(self.client.post('/api/auth/me/change-password/', new, format='json').status_code, 200)
        self.assertEqual(self.client.get('/api/notifications/').status_code, 200)

    def test_email_link(self):
        self.client.force_authenticate(self.admin)
        r = self.reset(self.youth, method='email_link')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertNotIn('temporary_password', r.data)
        self.assertEqual(mail.outbox[-1].to, ['y@example.com'])
        self.youth.refresh_from_db()
        self.assertTrue(self.youth.check_password(PW))   # unchanged until the owner uses the link


class UsernameShapeTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(email='m@example.com', password=PW, is_email_verified=True)
        self.client.force_authenticate(self.user)

    def test_letters_one_special_character_numbers(self):
        for good in ('mjay_13', 'Mjay@13', 'abc.1', 'abcdefgh#2026', 'markjaysonramilo@13', 'abcdefghijklmnopqrst_1'):
            r = self.client.patch('/api/auth/me/', {'username': good}, format='json')
            self.assertEqual((r.status_code, r.data['username']), (200, good.lower()), r.data)

    def test_a_username_with_an_at_sign_signs_in(self):
        self.client.patch('/api/auth/me/', {'username': 'Mjay@13'}, format='json')
        self.client.force_authenticate(None)
        for typed in ('mjay@13', 'MJay@13', 'm@example.com'):
            r = self.client.post('/api/auth/login/', {'email': typed, 'password': PW}, format='json')
            self.assertEqual(r.status_code, 200, typed)

    def test_an_older_username_survives_other_edits(self):
        self.user.username = 'juan.cruz'
        self.user.save()
        self.client.force_authenticate(User.objects.create_user(email='s@example.com', password=PW, role='super_admin'))
        r = self.client.patch(f'/api/auth/admin/users/{self.user.pk}/', {'email': 'new@example.com', 'username': 'juan.cruz'}, format='json')
        self.assertEqual((r.status_code, r.data['username']), (200, 'juan.cruz'), r.data)

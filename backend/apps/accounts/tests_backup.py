import io
import sqlite3
import tempfile
import zipfile
from pathlib import Path

from django.core.management import call_command
from django.test import SimpleTestCase, override_settings

from apps.accounts import backup_tools as bt


class BackupRestoreTests(SimpleTestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name) / 'site'
        root.mkdir()
        self.db = root / 'db.sqlite3'
        con = sqlite3.connect(self.db)
        con.execute('create table t (v text)')
        con.execute("insert into t values ('before')")
        con.commit()
        con.close()
        (root / 'private_media' / 'ids').mkdir(parents=True)
        (root / 'private_media' / 'ids' / 'a.jpg').write_bytes(b'photo')
        (root / 'media').mkdir()
        (root / 'media' / 'b.png').write_bytes(b'avatar')
        self.dest = Path(self.tmp.name) / 'out'
        cfg = override_settings(
            DATABASES={'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': str(self.db)}},
            MEDIA_ROOT=root / 'media', PRIVATE_MEDIA_ROOT=root / 'private_media',
        )
        cfg.enable()
        self.addCleanup(cfg.disable)
        self.root = root

    def _value(self, path=None):
        con = sqlite3.connect(path or self.db)
        try:
            return con.execute('select v from t').fetchone()[0]
        finally:
            con.close()

    def test_backup_then_restore_brings_back_data_and_files(self):
        path, manifest = bt.make_backup(self.dest)
        self.assertEqual(manifest['files'], {'private_media': 1, 'media': 1})
        con = sqlite3.connect(self.db)
        con.execute("update t set v='broken'")
        con.commit()
        con.close()
        (self.root / 'private_media' / 'ids' / 'a.jpg').write_bytes(b'ruined')
        safety = bt.restore_backup(path)
        self.assertEqual(self._value(), 'before')
        self.assertEqual((self.root / 'private_media' / 'ids' / 'a.jpg').read_bytes(), b'photo')
        # the database from before the restore is kept, so a mistaken restore can be undone
        self.assertEqual(self._value(safety), 'broken')

    def test_only_the_newest_backups_are_kept(self):
        self.dest.mkdir()
        for stamp in ('20200101-000000', '20200102-000000', '20200103-000000'):
            (self.dest / f'{bt.PREFIX}{stamp}.zip').write_bytes(b'x')
        bt.make_backup(self.dest, keep=2)
        self.assertEqual(len(list(self.dest.glob(f'{bt.PREFIX}*.zip'))), 2)

    def test_a_tampered_backup_is_refused(self):
        path, _ = bt.make_backup(self.dest)
        bad = self.dest / 'bad.zip'
        with zipfile.ZipFile(path) as src, zipfile.ZipFile(bad, 'w') as out:
            for n in src.namelist():
                out.writestr(n, b'tampered' if n == bt.DB_NAME_IN_ZIP else src.read(n))
        with self.assertRaises(bt.BackupError):
            bt.restore_backup(bad)
        self.assertEqual(self._value(), 'before')

    def test_unsafe_paths_change_nothing(self):
        path, _ = bt.make_backup(self.dest)
        evil = self.dest / 'evil.zip'
        with zipfile.ZipFile(path) as src, zipfile.ZipFile(evil, 'w') as out:
            for n in src.namelist():
                out.writestr(n, src.read(n))
            out.writestr('media/../../escaped.txt', b'x')
        with self.assertRaises(bt.BackupError):
            bt.restore_backup(evil)
        self.assertFalse((self.root.parent / 'escaped.txt').exists())

    def test_commands_run(self):
        call_command('backup_data', dest=str(self.dest), keep=5, stdout=io.StringIO())
        archive = next(self.dest.glob(f'{bt.PREFIX}*.zip'))
        call_command('restore_data', str(archive), check=True, stdout=io.StringIO())

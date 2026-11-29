"""
Backup and restore of everything LYDOP cannot rebuild: the database, the public media and the private media
(the photos of the IDs). One backup is one zip file:

    manifest.json        when it was made, what is inside, and the checksum of the database
    database.sqlite3     a consistent copy of the database (made with SQLite's own backup, safe while the site is running)
    private_media/...    the private files (ID photos)
    media/...            the public files (avatars, uploads)
"""
import hashlib
import json
import os
import sqlite3
import tempfile
import zipfile
from datetime import datetime
from pathlib import Path

from django.conf import settings

PREFIX = 'lydop-backup-'
DB_NAME_IN_ZIP = 'database.sqlite3'
FOLDERS = (('private_media', 'PRIVATE_MEDIA_ROOT'), ('media', 'MEDIA_ROOT'))


class BackupError(Exception):
    pass


def default_backup_dir() -> Path:
    """Outside the project folder, so a `git pull` or a deploy never touches the backups."""
    return Path(os.getenv('BACKUP_DIR') or Path.home() / 'lydop_backups')


def database_path() -> Path:
    db = settings.DATABASES['default']
    if 'sqlite3' not in db['ENGINE']:
        raise BackupError('This backup works with the SQLite database that LYDOP uses. Another database needs its own dump tool.')
    return Path(db['NAME'])


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def _copy_database(source: Path, target: Path) -> None:
    """SQLite's online backup: a consistent copy even while people are using the site."""
    src = sqlite3.connect(f'file:{source.as_posix()}?mode=ro', uri=True)
    dst = sqlite3.connect(target)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()


def _files(root: Path):
    if not root.is_dir():
        return
    for path in sorted(root.rglob('*')):
        if path.is_file():
            yield path


def make_backup(dest: Path | None = None, keep: int = 14) -> tuple[Path, dict]:
    dest = Path(dest) if dest else default_backup_dir()
    dest.mkdir(parents=True, exist_ok=True)
    now = datetime.now()
    final = dest / f'{PREFIX}{now:%Y%m%d-%H%M%S}.zip'
    partial = final.with_suffix('.zip.partial')   # a half-written backup is never mistaken for a good one

    with tempfile.TemporaryDirectory() as tmp:
        db_copy = Path(tmp) / DB_NAME_IN_ZIP
        _copy_database(database_path(), db_copy)
        counts = {}
        with zipfile.ZipFile(partial, 'w', zipfile.ZIP_DEFLATED) as zf:
            zf.write(db_copy, DB_NAME_IN_ZIP)
            for name, setting in FOLDERS:
                root = Path(getattr(settings, setting))
                n = 0
                for path in _files(root):
                    zf.write(path, f'{name}/{path.relative_to(root).as_posix()}')
                    n += 1
                counts[name] = n
            manifest = {
                'app': 'LYDOP',
                'created_at': now.isoformat(timespec='seconds'),
                'database_sha256': _sha256(db_copy),
                'files': counts,
            }
            zf.writestr('manifest.json', json.dumps(manifest, indent=2))
    try:
        os.chmod(partial, 0o600)   # it holds ID photos: only the owner of the account may read it
    except OSError:
        pass
    partial.replace(final)
    prune(dest, keep)
    return final, manifest


def prune(dest: Path, keep: int) -> list[Path]:
    """Keep the newest `keep` backups and delete the older ones."""
    backups = sorted(dest.glob(f'{PREFIX}*.zip'))
    old = backups[:-keep] if keep > 0 else []
    for path in old:
        path.unlink()
    return old


def read_manifest(archive: Path) -> dict:
    """Checks that the archive is a whole LYDOP backup and returns its manifest. Raises BackupError otherwise."""
    if not zipfile.is_zipfile(archive):
        raise BackupError('That file is not a zip backup.')
    with zipfile.ZipFile(archive) as zf:
        if zf.testzip() is not None:
            raise BackupError('The backup is damaged (a file inside could not be read).')
        names = set(zf.namelist())
        if 'manifest.json' not in names or DB_NAME_IN_ZIP not in names:
            raise BackupError('That zip is not a LYDOP backup.')
        manifest = json.loads(zf.read('manifest.json'))
        digest = hashlib.sha256(zf.read(DB_NAME_IN_ZIP)).hexdigest()
    if digest != manifest.get('database_sha256'):
        raise BackupError('The database inside the backup does not match its checksum. Do not use this backup.')
    return manifest


def restore_backup(archive: Path) -> Path:
    """
    Puts the backup back. The current database is first saved next to itself (so even a mistaken restore can be undone).
    Files are put back over the existing ones; files made after the backup are left alone.
    Returns the path of the saved copy of the previous database.
    """
    archive = Path(archive)
    read_manifest(archive)
    db = database_path()
    safety = db.with_name(f'{db.name}.before-restore-{datetime.now():%Y%m%d-%H%M%S}')
    with zipfile.ZipFile(archive) as zf:
        # Work out every target first: nothing is changed if the zip has even one unsafe path.
        plan = []
        for name, setting in FOLDERS:
            root = Path(getattr(settings, setting)).resolve()
            for member in zf.namelist():
                if not member.startswith(f'{name}/') or member.endswith('/'):
                    continue
                target = (root / member[len(name) + 1:]).resolve()
                if root not in target.parents:   # never write outside the media folder, whatever the zip says
                    raise BackupError(f'Unsafe path in the backup: {member}')
                plan.append((member, target))
        if db.exists():
            _copy_database(db, safety)
        incoming = db.with_name(db.name + '.incoming')   # same folder, so the swap is one atomic step
        incoming.write_bytes(zf.read(DB_NAME_IN_ZIP))
        os.replace(incoming, db)
        for member, target in plan:
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(member) as src, open(target, 'wb') as out:
                out.write(src.read())
    return safety

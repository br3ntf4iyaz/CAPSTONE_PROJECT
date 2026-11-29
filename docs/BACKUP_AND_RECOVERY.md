# LYDOP: Backup and Recovery

What cannot be rebuilt if it is lost: the **database** (accounts, events, applications, tickets...) and the **uploaded files**, above all the **photos of the IDs** (`private_media`). One backup is one zip file with all of it.

## 1. Make a backup now

On PythonAnywhere, open a **Bash console** and run:

```bash
source ~/lydop-venv/bin/activate && cd ~/CAPSTONE_PROJECT/backend && python manage.py backup_data
```

The backup is saved in `~/lydop_backups/` as `lydop-backup-YYYYMMDD-HHMMSS.zip`.
It is outside the project folder, so a `git pull` or a deploy never touches it.
The newest 14 are kept and older ones are deleted (change with `--keep 30`).

## 2. Make it automatic (daily)

PythonAnywhere → **Tasks** tab → **Scheduled** → set a time (for example 03:00) and the command below.
Replace `YOURUSERNAME` with the PythonAnywhere username:

```bash
/home/YOURUSERNAME/lydop-venv/bin/python /home/YOURUSERNAME/CAPSTONE_PROJECT/backend/manage.py backup_data
```

## 3. Keep a copy somewhere else (important)

A backup on the same server does not help if the account itself is lost. About once a week,
PythonAnywhere → **Files** tab → `lydop_backups` → download the newest zip and keep it on a USB drive or the LYDO
office computer.

**The zip contains the ID photos of young people. Treat it like the IDs themselves:**
do not email it, do not put it in a public or shared drive, and keep it only where LYDO staff in charge can open it.

## 4. Check that a backup is whole (do this once in a while)

```bash
python manage.py restore_data ~/lydop_backups/NAME-OF-THE-ZIP.zip --check
```

It changes nothing. It only says if the backup can be read and if its database matches its checksum.

## 5. Recover (put a backup back)

Use this only when data is lost or damaged.

1. Open the Bash console and run (use the real zip name):

```bash
source ~/lydop-venv/bin/activate && cd ~/CAPSTONE_PROJECT/backend && python manage.py restore_data ~/lydop_backups/NAME-OF-THE-ZIP.zip
```

2. Type `RESTORE` when it asks.
3. Press **Reload** on the **Web** tab.

What it does: it first saves the current database as `db.sqlite3.before-restore-<time>` (so even a mistaken restore can be undone),
then puts back the database and the files from the zip. Files made after the backup are not deleted.
Everything done on the site after the backup was made (new accounts, applications...) is gone from the database; this is why backups are daily.

If you are restoring from a zip you downloaded, first upload it to `~/lydop_backups/` with the **Files** tab.

## Notes

- The command works with the SQLite database LYDOP uses now. If the system moves to another database (MySQL, PostgreSQL), the backup command must be changed.
- The `.env` file (secret keys) is **not** in the backup on purpose. Keep a separate private copy of it.

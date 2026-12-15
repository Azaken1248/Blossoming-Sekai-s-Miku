# Backups and restore

`npm run backup` makes a backup. It needs Node only, no MongoDB tools.

Add to `.env`:

- `BACKUP_DIR` - Where backups go. Use a different disk from the server's own, or a synced folder, so one failure cannot lose both
- `BACKUP_RETENTION_DAYS` - Days to keep (default `14`). The newest backup is never removed
- `BACKUP_COPY_DIR` - Optional. Each verified backup is copied here and checked again, with the same retention. Collect it from here
- `MIRROR_URI` - Optional. Each verified backup is restored here, replacing what was there, so an off-site database always holds last night's data. The database name must end in `_mirror` and the address must differ from `MONGO_URI`, so the mirror can never drop live data
- `DEV_USER_IDS` - Optional. Who gets a Discord DM, sent with `BOT_TOKEN`, when any step fails

## What a run does

Each run writes `sekai-<UTC time>/`: one gzipped EJSON file per collection plus `manifest.json` with counts and indexes. It then re-reads every file to check the counts, deletes backups past retention and logs the database size. The copy and the mirror run only after that check. If the copy fails the mirror still runs; any failure exits with code 1 and sends the DM. A failed backup leaves nothing half written.

Backups contain member data. Keep `BACKUP_DIR` and `BACKUP_COPY_DIR` readable only by the account that runs the bot.

## Scheduling

Run it nightly. On Windows (Task Scheduler):

```powershell
schtasks /Create /TN "Sekai backup" /SC DAILY /ST 03:00 /TR "cmd /c cd /d \"C:\path\to\Blossoming Sekai's Miku\" && npm run backup >> backup.log 2>&1"
```

On Linux (`crontab -e`):

```
0 3 * * * "/path/to/Blossoming Sekai's Miku/ops/miku/miku" backup >> /path/to/backup.log 2>&1
```

This runs in the [production image](./deployment.md#commands). Without Docker, run `npm run backup` from the checkout instead.

`npm run mirror` restores the newest backup into `MIRROR_URI` by hand, for example to seed the mirror the first time.

## Restoring

To restore, point at an empty database. Restore refuses any database that already has one of the backed-up collections, so it cannot overwrite live data. The target is an address or, better, the name of a `.env` line holding one, so no password goes on the command line. `--database` picks another database on the same server:

```
npm run restore -- <BACKUP_DIR>/sekai-20261122T030000Z LOCAL_MONGO_URI --database sekai_rehearsal
```

To check a database against a backup, collection by collection (document counts, and every index with its options):

```
npm run db:compare -- <BACKUP_DIR>/sekai-20261122T030000Z LOCAL_MONGO_URI --database sekai_rehearsal
```

It prints `ok` or `DIFF` per collection and exits 1 on any difference. With no `.env` line named it checks `MONGO_URI`.

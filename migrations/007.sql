-- Only source positions and validation outcomes are retained after import.
create table import_issues (
  jid uuid not null references jobs on delete cascade,
  row_number int not null check (row_number > 0),
  status text not null check (status in ('invalid', 'duplicate')),
  reason text not null,
  primary key(jid,row_number)
);

-- Keep the exact members inserted by each import for an optional follow-up check.
create table import_members (
  jid uuid not null references jobs on delete cascade,
  pid uuid not null references proxies on delete cascade,
  primary key(jid,pid)
);
create index import_members_pid on import_members(pid);

create index jobs_import_created on jobs(created desc) where kind='Import';
create index jobs_pending_created on jobs(created desc) where state in ('queued','running');
create index events_alerts on events(at desc,id desc) where result<>'OK';
create index sessions_expiry on sessions(expires);
create index limits_expiry on limits(expires);
create index profiles_group on profiles(gid);
create index proxies_latency on proxies(latency);
create index proxies_kind on proxies(kind);
create index proxies_code on proxies(code);

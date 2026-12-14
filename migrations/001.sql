create table users(id uuid primary key default gen_random_uuid(), name text unique not null, hash text not null);
create table sessions(token text primary key, uid uuid not null references users on delete cascade, expires timestamptz not null);
create table limits(bucket text primary key, hits int not null, expires timestamptz not null);
create table settings(id int primary key check(id=1), config jsonb not null default '{}',secret text,heartbeat timestamptz);
insert into settings(id) values(1);
create table groups(id uuid primary key default gen_random_uuid(),name text unique not null,created timestamptz default now());
create table proxies(id uuid primary key default gen_random_uuid(),name text not null,host text not null,port int not null check(port between 1 and 65535),protocol text not null,secret text,identity text not null unique,
country text not null default '',code text not null default '',city text not null default '',isp text not null default '',asn text not null default '',provider text not null default '',kind text not null default 'Unknown',tags text[] not null default '{}',gid uuid references groups on delete set null,notes text not null default '',weight int not null default 1,enabled boolean not null default true,monitor boolean not null default true,minutes int, due timestamptz default now(),revision integer not null default 0,
status text not null default 'Unknown',failures int not null default 0,latency int,ip text, tested timestamptz,success timestamptz,failed timestamptz,created timestamptz not null default now(),updated timestamptz not null default now());
create index on proxies(gid);create index on proxies(created desc);create index on proxies(due) where enabled and monitor;create index on proxies(status);create index on proxies(country);create index on proxies(protocol);create index on proxies(provider);create index on proxies using gin(tags);
create view inventory as select p.id,p.name,host,port,protocol,country,code,city,isp,asn,provider,kind,tags,gid,g.name as "group",notes,weight,enabled,monitor,minutes,status,failures,latency,ip,tested,success,failed,p.created,updated,secret is not null as authenticated from proxies p left join groups g on g.id=p.gid;
create table tests(id bigint generated always as identity primary key,pid uuid references proxies on delete cascade,at timestamptz not null default now(),ok boolean not null,ip text,changed boolean default false,latency int,tcp int,tls int,ttfb int,total int,http int,dns text,error text,geo jsonb not null default '{}');
create index on tests(pid,at desc);create index on tests(at desc);
create table profiles(id uuid primary key default gen_random_uuid(),name text unique not null,gid uuid references groups on delete cascade,config jsonb not null,cursor int default 0,sticky uuid references proxies on delete set null,created timestamptz default now());
create table events(id bigint generated always as identity primary key,at timestamptz not null default now(),event text not null,pid uuid,result text not null,details text not null);
create index on events(at desc);create index on events(pid);
create table jobs(id uuid primary key default gen_random_uuid(),kind text not null,pid uuid references proxies on delete cascade,payload text,state text not null default 'queued',summary jsonb,attempt int not null default 0,lease uuid,due timestamptz not null default now(),created timestamptz not null default now(),updated timestamptz not null default now());
create unique index pending_probe on jobs(pid) where state in ('queued','running');
create index on jobs(due) where state in ('queued','running');
create index on jobs(created desc);

create table if not exists users(id serial primary key,email text unique not null,tier text not null default 'standard',expires_at timestamptz not null default now(),device_hash text unique,banned boolean default false,created_at timestamptz default now());
create table if not exists otps(email text primary key,code text not null,expires_at timestamptz not null,attempts int default 0);
create table if not exists files(id serial primary key,title text not null,description text default '',tier text not null default 'standard',price_cents int not null default 0,path text not null,size bigint default 0,mime text default 'application/octet-stream',created_at timestamptz default now());
create table if not exists reactions(file_id int references files(id) on delete cascade,user_id int references users(id) on delete cascade,kind text not null,primary key(file_id,user_id,kind));
create table if not exists purchases(user_id int references users(id) on delete cascade,file_id int references files(id) on delete cascade,primary key(user_id,file_id));
create table if not exists plans(tier text primary key,price_cents int not null,days int not null default 30,perks text default '');
insert into plans values('standard',4900,30,'Standard library|Shared download lane'),('premium',9900,30,'Premium library|Priority download lane|Monthly bonus drops'),('diamond',19900,30,'Diamond vault|Fastest lane, never queued|Early access to every release') on conflict do nothing;
create table if not exists coupons(code text primary key,percent int not null,max_uses int default 0,used int default 0,expires_at timestamptz,active boolean default true);
create table if not exists payments(id serial primary key,user_id int references users(id),kind text not null,ref text not null,amount_cents int not null,coupon text,status text default 'pending',token text unique,created_at timestamptz default now());
create table if not exists announcements(id serial primary key,title text not null,body text not null,created_at timestamptz default now());
create table if not exists tickets(id serial primary key,user_id int references users(id),subject text not null,message text not null,reply text,status text default 'open',created_at timestamptz default now());
create table if not exists servers(id text primary key,name text not null,country text default '',city text default '',protocol text default 'standard',tier text not null default 'standard',priority int default 100,network_id text,enabled boolean default true,config text not null,created_at timestamptz default now());
create table if not exists networks(id text primary key,name text not null,carrier text default '',icon text default 'globe',detail text default '',tier text default 'standard',priority int default 100,enabled boolean default true);
create table if not exists settings(key text primary key,value text not null);
create table if not exists google_states(state text primary key,device jsonb not null,token text,user_json text,error text,expires_at timestamptz not null);
alter table users alter column email drop not null;
alter table users add column if not exists manufacturer text default '';
alter table users add column if not exists model text default '';
alter table users add column if not exists os_version text default '';
alter table users add column if not exists app_version text default '';
alter table users add column if not exists platform text default '';
alter table users add column if not exists last_seen timestamptz;
alter table users add column if not exists label text default '';
alter table users add column if not exists cert text default '';
alter table servers add column if not exists online boolean default null;
alter table servers add column if not exists checked_at timestamptz;
create table if not exists tunnel_workers(
  id text primary key,
  name text not null default '',
  host text not null,
  port int not null default 443,
  ws_path text not null,
  client_uuid text not null,
  location_id text,
  state text not null default 'available',
  enabled boolean not null default true,
  last_seen timestamptz,
  created_at timestamptz default now(),
  metadata jsonb not null default '{}'::jsonb
);
alter table tunnel_workers add column if not exists state text not null default 'available';
alter table tunnel_workers add column if not exists enabled boolean not null default true;
alter table tunnel_workers add column if not exists last_seen timestamptz;
alter table tunnel_workers add column if not exists location_id text;
alter table tunnel_workers add column if not exists metadata jsonb not null default '{}'::jsonb;

-- Combined Monarch engine catalogue metadata. Existing records remain Xray by default.
alter table servers add column if not exists engine_type text not null default 'xray';
alter table servers add column if not exists transport_mode text not null default 'xray';
alter table servers add column if not exists worker_id text;
alter table tunnel_workers add column if not exists engine_types jsonb not null default '["xray"]'::jsonb;
alter table tunnel_workers add column if not exists protocols jsonb not null default '["vless"]'::jsonb;
alter table tunnel_workers add column if not exists transport_modes jsonb not null default '["ws_tls"]'::jsonb;

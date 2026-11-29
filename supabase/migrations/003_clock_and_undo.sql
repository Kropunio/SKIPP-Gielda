-- Giełda SKIPP — migracja 003: sterowanie zegarem tury i cofanie kroków prowadzącego.
-- Uruchom w SQL Editorze po 001 i 002. Można uruchomić wielokrotnie.
--  * host_clock: pauza / wznowienie / ±sekundy / zegar od nowa,
--  * host_undo : cofnięcie startu tury albo zamknięcia tury (tura wraca z zatrzymanym zegarem).
-- Zdarzenia zostają append-only: cofnięcie to NOWE zdarzenie, a silnik (js/engine.js) pomija unieważnione.

alter table public.games add column if not exists paused_at timestamptz;

-- pauza istnieje tylko w otwartej turze (zamknięcie, reset i cofnięcie startu ją czyszczą)
create or replace function private.clear_pause()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.phase <> 'open' then new.paused_at := null; end if;
  return new;
end;
$$;
drop trigger if exists games_clear_pause on public.games;
create trigger games_clear_pause before update on public.games for each row execute function private.clear_pause();

-- w czasie pauzy serwer nie przyjmuje transakcji
create or replace function private.block_paused_trade()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.type = 'trade' and exists (select 1 from public.games g where g.id = new.game_id and g.paused_at is not null) then
    raise exception 'Gra wstrzymana — handel chwilowo zablokowany.';
  end if;
  return new;
end;
$$;
drop trigger if exists events_block_paused_trade on public.events;
create trigger events_block_paused_trade before insert on public.events for each row execute function private.block_paused_trade();

create or replace function private.epoch_ms(t timestamptz)
returns bigint
language sql
immutable
set search_path = ''
as $$ select floor(extract(epoch from t) * 1000)::bigint; $$;

create or replace function public.host_clock(p_game text, p_pin text, p_action text, p_seconds int default 0)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.games;
  v_start timestamptz;
  v_paused timestamptz;
  v_dur int;
  v_elapsed int;
begin
  perform private.assert_host(p_game, p_pin);
  select * into g from public.games where id = p_game for update;
  if g.phase <> 'open' then raise exception 'Nie ma otwartej tury.'; end if;
  v_start := g.turn_started_at;
  v_paused := g.paused_at;
  v_dur := g.turn_duration;
  v_elapsed := greatest(0, ceil(extract(epoch from (coalesce(v_paused, now()) - v_start)))::int);

  if p_action = 'add' then
    if p_seconds is null or p_seconds = 0 or abs(p_seconds) > 3600 then raise exception 'Nieprawidłowa liczba sekund.'; end if;
    -- po upływie czasu „+1 min” ma dać pełną minutę od teraz
    v_dur := case when p_seconds > 0 then greatest(v_dur, v_elapsed) + p_seconds else greatest(v_dur + p_seconds, v_elapsed) end;
  elsif p_action = 'pause' then
    if v_paused is not null then raise exception 'Zegar już stoi.'; end if;
    if now() >= v_start + make_interval(secs => v_dur) then raise exception 'Czas tury już minął.'; end if;
    v_paused := now();
  elsif p_action = 'resume' then
    if v_paused is null then raise exception 'Zegar nie jest wstrzymany.'; end if;
    v_start := v_start + (now() - v_paused);
    v_paused := null;
  elsif p_action = 'restart' then
    if coalesce(p_seconds, 0) <> 0 then v_dur := p_seconds; end if;
    v_start := now();
    v_paused := null;
  else
    raise exception 'Nieznana akcja zegara.';
  end if;
  v_dur := least(7200, greatest(5, v_dur));

  update public.games set turn_started_at = v_start, turn_duration = v_dur, paused_at = v_paused where id = p_game;
  insert into public.events (game_id, type, turn, payload)
    values (p_game, 'turn', g.turn, jsonb_build_object('action', 'clock', 'turn', g.turn,
      'startedAt', private.epoch_ms(v_start), 'duration', v_dur, 'pausedAt', private.epoch_ms(v_paused)));
  perform private.bump(p_game);
end;
$$;

create or replace function public.host_undo(p_game text, p_pin text, p_seconds int default 120)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.games;
  v_phase text;
  v_turn int;
begin
  perform private.assert_host(p_game, p_pin);
  select * into g from public.games where id = p_game for update;
  if g.phase = 'lobby' then raise exception 'Nie ma czego cofać.'; end if;

  if g.phase = 'open' then
    v_turn := g.turn - 1;
    v_phase := case when v_turn >= 1 then 'closed' else 'lobby' end;
    insert into public.events (game_id, type, turn, payload)
      values (p_game, 'turn', g.turn, jsonb_build_object('action', 'undo_start', 'turn', g.turn));
    update public.games set phase = v_phase, turn = v_turn, turn_started_at = null, turn_duration = null where id = p_game;
  else
    if p_seconds is null or p_seconds not between 5 and 7200 then raise exception 'Nieprawidłowa długość tury.'; end if;
    v_turn := g.turn;
    v_phase := 'open';
    insert into public.events (game_id, type, turn, payload)
      values (p_game, 'turn', g.turn, jsonb_build_object('action', 'reopen', 'turn', g.turn,
        'startedAt', private.epoch_ms(now()), 'duration', p_seconds, 'pausedAt', private.epoch_ms(now())));
    update public.games set phase = 'open', turn_started_at = now(), turn_duration = p_seconds, paused_at = now() where id = p_game;
  end if;
  perform private.bump(p_game);
  return jsonb_build_object('phase', v_phase, 'turn', v_turn);
end;
$$;

-- get_scenario jak w 002, z jedną zmianą: miesiąc liczony do chwili pauzy
create or replace function public.get_scenario(p_game text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  g public.games;
  sc jsonb;
  n int;
  v_idx int;
  v_rates int;
  v_vis int;
  v_mpt int;
  v_month int := 0;
  v_elapsed numeric;
  v_assets jsonb;
  v_turns jsonb;
  v_puzzles jsonb;
begin
  select * into g from public.games where id = p_game;
  if not found then return null; end if;
  select s.scenario into sc from public.game_secrets s where s.game_id = p_game;
  if sc is null then return null; end if;

  n := (sc -> 'config' ->> 'turns')::int;
  v_mpt := coalesce((sc -> 'config' ->> 'monthsPerTurn')::int, 3);
  v_idx := case g.phase when 'lobby' then 0 when 'open' then g.turn - 1 when 'finished' then n else least(g.turn, n) end;
  v_rates := case g.phase when 'lobby' then 1 when 'open' then g.turn when 'finished' then n else least(g.turn + 1, n) end;
  v_vis := case g.phase when 'lobby' then 0 else g.turn end;
  if g.phase = 'open' and g.turn_started_at is not null and g.turn_duration > 0 then
    v_elapsed := extract(epoch from (coalesce(g.paused_at, now()) - g.turn_started_at));   -- pauza zatrzymuje też eventy miesięcy
    v_month := least(v_mpt, greatest(1, floor(v_elapsed / (g.turn_duration::numeric / v_mpt))::int + 1));
  end if;

  select coalesce(jsonb_agg(
    case
      when a ? 'prices' then jsonb_set(a, '{prices}', coalesce((
        select jsonb_agg(case when ord - 1 <= v_idx then p else 'null'::jsonb end order by ord)
          from jsonb_array_elements(a -> 'prices') with ordinality as t(p, ord)), '[]'::jsonb))
      when a ? 'rates' then jsonb_set(a, '{rates}', coalesce((
        select jsonb_agg(case when ord <= v_rates then p else 'null'::jsonb end order by ord)
          from jsonb_array_elements(a -> 'rates') with ordinality as t(p, ord)), '[]'::jsonb))
      else a
    end order by o), '[]'::jsonb)
    into v_assets
    from jsonb_array_elements(sc -> 'assets') with ordinality as x(a, o);

  select coalesce(jsonb_agg(
    (tt - 'news' - 'summary' - 'months') || jsonb_build_object(
      'news', case when o <= v_vis then coalesce(tt -> 'news', '[]'::jsonb) else '[]'::jsonb end,
      'summary', case when o < g.turn or g.phase = 'finished' then coalesce(tt -> 'summary', to_jsonb(''::text)) else to_jsonb(''::text) end,
      'months', coalesce((
        select jsonb_agg(
          (m - 'event') || jsonb_build_object('event',
            case when o < g.turn or (o = g.turn and g.phase <> 'open') or (o = g.turn and mo <= v_month)
                 then coalesce(m -> 'event', 'null'::jsonb) else 'null'::jsonb end)
          order by mo)
          from jsonb_array_elements(tt -> 'months') with ordinality as mm(m, mo)), '[]'::jsonb)
    ) order by o), '[]'::jsonb)
    into v_turns
    from jsonb_array_elements(sc -> 'turns') with ordinality as y(tt, o);

  select coalesce(jsonb_agg(z - 'answers' - 'answerHashes' order by o), '[]'::jsonb)
    into v_puzzles
    from jsonb_array_elements(coalesce(sc -> 'puzzles', '[]'::jsonb)) with ordinality as w(z, o);

  return (sc - 'assets' - 'turns' - 'puzzles') || jsonb_build_object(
    'assets', v_assets,
    'turns', v_turns,
    'puzzles', v_puzzles,
    '_reveal', jsonb_build_object('phase', g.phase, 'turn', g.turn, 'month', v_month, 'rev', g.rev)
  );
end;
$$;

revoke all on function public.host_clock(text, text, text, int), public.host_undo(text, text, int) from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function public.host_clock(text, text, text, int), public.host_undo(text, text, int) to anon, authenticated;

notify pgrst, 'reload schema';

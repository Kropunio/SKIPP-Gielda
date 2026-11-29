-- Giełda SKIPP — migracja 003: płatne podpowiedzi.
-- Wymaga 001_init.sql i 002_hide_future_and_lockout.sql. Można uruchomić ponownie (idempotentna).
--
-- Zespół kupuje w trakcie tury podpowiedź o wybranej drużynie (aktywo typu "stock"): dowiaduje się, czy jej kurs
-- na koniec tej tury wzrośnie, spadnie, czy się nie zmieni. Cena i limit na turę są w scenariuszu
-- (config.hintPrice w zł, config.hintsPerTurn). Opłatę potrąca silnik gry przy odtwarzaniu zdarzeń (typ 'hint').
--
-- Kierunek NIE jest zapisywany w zdarzeniu (tabela events jest czytelna dla wszystkich graczy).
-- Zespół pobiera kierunki swoich podpowiedzi funkcją team_hints (wymaga kodu zespołu).
-- Ograniczenie: serwer nie zna salda zespołu. Zespół bez gotówki dostanie kierunek, ale silnik odrzuci opłatę
-- (zdarzenie „odrzucone” w dzienniku). Aplikacja nie pozwala kupić podpowiedzi bez gotówki.

alter table public.events drop constraint if exists events_type_check;
alter table public.events add constraint events_type_check
  check (type in ('trade', 'puzzle', 'adjustment', 'turn', 'hint'));

-- Kierunek zmiany kursu aktywa w turze p_turn wg ukrytego scenariusza: 'up' | 'down' | 'flat' | null.
create or replace function private.hint_direction(p_game text, p_asset text, p_turn int)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_prices jsonb;
  v_prev numeric;
  v_next numeric;
begin
  select a -> 'prices' into v_prices
    from public.game_secrets s, jsonb_array_elements(s.scenario -> 'assets') a
   where s.game_id = p_game and a ->> 'id' = p_asset and a ->> 'type' = 'stock';
  if v_prices is null then return null; end if;
  v_prev := (v_prices ->> (p_turn - 1))::numeric;
  v_next := (v_prices ->> p_turn)::numeric;
  if v_prev is null or v_next is null then return null; end if;
  return case when v_next > v_prev then 'up' when v_next < v_prev then 'down' else 'flat' end;
end;
$$;

-- Kupno podpowiedzi. Zwraca 'up' | 'down' | 'flat' albo błąd: 'denied' (zły kod), 'locked' (blokada),
-- 'limit' (limit na turę), 'already' (ta drużyna już w tej turze), 'off' (podpowiedzi wyłączone).
create or replace function public.team_hint(p_game text, p_team uuid, p_code text, p_asset text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.games;
  sc jsonb;
  v_status text;
  v_price numeric;
  v_limit int;
  v_count int;
  v_dir text;
begin
  v_status := private.team_guard(p_game, p_team, p_code);
  if v_status = 'bad' then return 'denied'; end if;
  if v_status = 'locked' then return 'locked'; end if;
  perform private.rate_limit(p_team);
  select * into g from public.games where id = p_game;
  if g.phase <> 'open' then raise exception 'Podpowiedź można kupić tylko w trakcie tury.'; end if;
  if now() > g.turn_started_at + make_interval(secs => g.turn_duration + 3) then
    raise exception 'Czas tury minął.';
  end if;
  if p_asset is null or p_asset !~ '^[a-z0-9_-]{1,32}$' then raise exception 'Nieznana drużyna.'; end if;
  select s.scenario into sc from public.game_secrets s where s.game_id = p_game;
  v_price := coalesce((sc -> 'config' ->> 'hintPrice')::numeric, 0);
  v_limit := coalesce((sc -> 'config' ->> 'hintsPerTurn')::int, 1);
  if v_price <= 0 then return 'off'; end if;
  v_dir := private.hint_direction(p_game, p_asset, g.turn);
  if v_dir is null then raise exception 'Podpowiedź dotyczy tylko drużyn.'; end if;
  -- blokada wiersza gry serializuje równoczesne zakupy (dwa telefony jednego zespołu)
  perform 1 from public.games where id = p_game for update;
  if exists (select 1 from public.events e where e.game_id = p_game and e.team_id = p_team and e.type = 'hint'
               and e.turn = g.turn and e.payload ->> 'asset' = p_asset) then
    return 'already';
  end if;
  select count(*) into v_count from public.events e
   where e.game_id = p_game and e.team_id = p_team and e.type = 'hint' and e.turn = g.turn;
  if v_count >= v_limit then return 'limit'; end if;
  insert into public.events (game_id, type, team_id, turn, payload)
    values (p_game, 'hint', p_team, g.turn, jsonb_build_object('asset', p_asset));
  return v_dir;
end;
$$;

-- Podpowiedzi zespołu z kierunkami (dla wszystkich telefonów zespołu). Przy złym kodzie: pusta lista.
create or replace function public.team_hints(p_game text, p_team uuid, p_code text)
returns table (event_id bigint, turn int, asset text, direction text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.team_guard(p_game, p_team, p_code) <> 'ok' then return; end if;
  return query
    select e.id, e.turn, e.payload ->> 'asset', private.hint_direction(p_game, e.payload ->> 'asset', e.turn)
      from public.events e
     where e.game_id = p_game and e.team_id = p_team and e.type = 'hint'
     order by e.id;
end;
$$;

revoke all on function
  private.hint_direction(text, text, int),
  public.team_hint(text, uuid, text, text),
  public.team_hints(text, uuid, text)
from public, anon, authenticated;

grant execute on function
  public.team_hint(text, uuid, text, text),
  public.team_hints(text, uuid, text)
to anon, authenticated;

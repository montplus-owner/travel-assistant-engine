# Changelog kontraktu

## Draft 3 wzgledem draft 2 (Change Request 02)
`schema_version` nadal "1.0" (PROPOSED). Minimalna korekta, bez rozszerzania zakresu.

### TRIP_PACKAGE
- deadline: `warn_min` (prog ostrzezenia, osobny od `buffer_min`), `rev`; walidator porownuje rzeczywiste chwile (strefy, dni) i podstawy czasu; `relates_to` miedzy roznymi podstawami odrzucane; cel planistyczny po terminie official minus bufor odrzucany.
- stages: `country` (ISO alfa-2); ID faz unikalne w pakiecie.
- activities: `route_id`, `cost.basis` (per_person/per_family/per_ride/other), `requirements[].check_id` + `blocking`; `deadline_id` musi wskazywac termin tego samego dnia/etapu; HARD nie zalezy od nie-HARD.
- checks[] (nowe): kontrole `requirement` i `live` z `max_age_min` i `rev`; warunek `live_check` wskazuje `check_id`; `remaining_min_at_least` wskazuje `deadline_id`.
- programs: `rev`; kazdy program zawiera wszystkie czynnosci HARD dnia; jeden poziom alternatywy.
- plan_b_rules: `rank_class` (safety przed normal), regula przelaczajaca program wymaga `day_id`; `when.accept_planning_estimate`; `signal_policy` na poziomie pakietu.
- emergency: `applies_to` {stage_ids, country_codes}; nakladajace sie zakresy z roznymi numerami odrzucane.
- routes: `rev`.

### TRIP_STATE
- `current_day_id`, `ship_time_change_epoch_ms`, `check_results`, `family_energy` {level, at, day_id}, `live_signals` z `day_id`, `active_program` {program_id, rev}, `rev` w `manual_deadlines` i `travel_estimates`, `orphaned` z `orphan_reason` + `skip_reason`, `stale_confirmations`.
- przyklad stanu: epoka kotwicy statku zgodna z reszta stanu (2030-05-12T15:00Z).

### Narzedzia i silnik (poza kontraktem)
- `src/time.mjs`: model chwil (instant), wybor dnia z niejednoznacznoscia, skok zegara w obie strony, ponowne potwierdzenie po zmianie czasu statku, bufor raz.
- `src/next.mjs`: swiezosc/zakres/rewizja => UNKNOWN, kontrole i wymagania blokujace, program dopuszczalny, rank_class, `selectEmergency` z `needs_choice`.
- `src/migrate.mjs`: uniewaznianie i przywracanie powiazanego stanu, `skip_reason`.
- testy: 222 (w tym 29 regresyjnych walidatora CR02, 7 migracji, matryca 342 zanonimizowana); walidator uruchamialny: `npm run check`.

## Draft 2 wzgledem draft 1 (Change Request 01)
Zmiany minimalne wzgledem istniejacego kontraktu; `schema_version` nadal "1.0" (PROPOSED).

## TRIP_PACKAGE
- time: czynnosc `date`, `timezone`, `end_date`, `end_timezone`; termin `date`, `timezone`, `basis` (zone|ship_manual), `time_role`, `window_start/end`, `confirmation`, `evidence`.
- terminy: `time` opcjonalne (official bez godziny = do sprawdzenia); `confirmed` opcjonalne; `relates_to` (cel -> official); `buffer_min` tylko dla plan_target; usuniete `supersedes_on_earlier`.
- zaleznosci: `depends_on` wymaga done (skipped nie spelnia); nowe `depends_on_settled` (done|skipped, tylko nie-HARD); `replaces`.
- Plan B: triggery `live_signal`, `travel_time`; `relative_to_deadline_id`; `when.family_energy_is`, `live_signals`, `route_id`, `travel_min_over`; `recommendation.switch_to_program_id`.
- nowe: `programs[]`, `routes[]` (czas, srodek, koszt z waluta i kwalifikacja), `place.hours`, `price_hint`, `menu_url`, `stay`, `activity.requirements`, `activity.cost`, `condition.source_id`.
- Travel Hub: `availability` (zamiast `requires_internet`), `manual_launch`.
- Emergency: kontakty z `kind`, `tel` jako `phone` (nie URL), zrodlo wymagane.
## TRIP_STATE
- `ship_time_anchor` -> `time_anchors` (ship lub strefa IANA); `manual_deadlines` jako obiekty ze zrodlem i podstawa czasu; `live_signals`, `family_energy`, `travel_estimates`, `active_program`; `orphaned` z `reason` i `package_revision`; `feedback` z polami Plan B; `import_history.action`.
## Nowe pliki
- `TRIP_FEEDBACK_SCHEMA.json`, `TRIP_STATE_EXAMPLE.json`.
## Narzedzia
- walidator semantyczny (ponad 100 przypadkow negatywnych), walidator stanu, migracja stanu, zapis dwufazowy z rollbackiem, eksport obserwacji.

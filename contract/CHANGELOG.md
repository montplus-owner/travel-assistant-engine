# Changelog kontraktu (draft 2 wzgledem draft 1), wg Change Request 01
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

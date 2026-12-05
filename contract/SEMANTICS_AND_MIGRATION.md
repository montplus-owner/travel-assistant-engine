# TRIP_PACKAGE / TRIP_STATE: semantyka i migracja (PROPOSED, v1.0 draft 2)

Status: PROPOSED po Change Request 01. Nie ACCEPTED do czasu zgody Travel Architect i wlasciciela. Walidator: `tools/validate-package.mjs`, migracja: `src/migrate.mjs`, zapis/rollback: `src/store.mjs`.

## 1. Zasady
- Pakiet to dane. Brak kodu, HTML (render przez textContent), nieznanych pol, kluczy `__proto__`/`constructor`/`prototype`. Linki: https (z hostem, bez danych logowania), geo (poprawne wspolrzedne), tel (tylko numer).
- Pakiet jest prywatny. Nie zawiera adresow noclegow (tylko `local_address_slot`, osobny dla kazdego noclegu), rezerwacji, dokumentow, hasel, kodow wejscia, identyfikatorow pasazerow. Walidator odrzuca wspolrzedne i `nav_query` noclegu.
- Stan jest oddzielony od pakietu. Aktualizacja i rollback pakietu nigdy nie nadpisuja go starym stanem.

## 2. Rozroznienia
| Zasada | Realizacja |
|---|---|
| Planowane != potwierdzone | `deadline.kind` (official / plan_target) + `confirmed`; official bez godziny to "do sprawdzenia", nie odliczanie |
| Lokalizacja != etap | etap i faza wybiera uzytkownik; GPS nie zmienia etapu ani statusu |
| Brak danych != brak ryzyka | nieznany etap, czas, sygnal LIVE, szacunek trasy => jawne "sprawdz"; nigdy "ok" |
| Czas != wykonanie | tylko uzytkownik zmienia status |
| Akceptacja planu != transakcja | brak pol platnosci/rezerwacji |
| Rekomendacja Plan B != zmiana | Plan B zwraca rekomendacje; `active_program` ustawia tylko uzytkownik |

## 3. Model czasu
- Dzien ma domyslna strefe IANA (`day.timezone`), ale moze obejmowac kilka stref. Czynnosc: `date`, `timezone` (poczatek) oraz `end_date`, `end_timezone` (koniec). Domyslnie: strefa etapu, potem dnia. Walidator porownuje start i koniec jako chwile (po przeliczeniu stref), nie jako godziny scienne.
- Podstawa czasu jest wlasnoscia etapu (`stage.time_basis`): `zone` (czas portu/miasta/lotniska), `ship_manual` (czas statku, wyłącznie kontekst `ship`), `none`, `device_local`. Czas portu i statku to oddzielne etapy; walidator nie pozwala zmieszac (etap statku ze strefa, termin ship_manual w etapie strefowym).
- Silnik nie uzywa daty ani zegara telefonu jako niejawnej prawdy: dzien biezacy = dzien, ktorego data zgadza sie z chwila przeliczona na strefe tego dnia. Poza zakresem => "poza podroza"; reczny wybor dnia => PODGLAD.
- Zegar urzadzenia: uzytkownik moze potwierdzic czas recznie (`state.time_anchors`: klucz `ship` albo strefa IANA). Kotwica wazna 12 h; cofniecie zegara urzadzenia (now < potwierdzenie) uniewaznia ja i UI pokazuje ostrzezenie. Zmiana strefy: czasy sa liczone z wall time w strefie dnia/etapu, wiec zmiana strefy telefonu nic nie zmienia.
- Nieznany czas statku: brak odliczania. Przejscie przez polnoc: termin nalezy do swojej `date` (domyslnie dnia); odliczanie liczy minuty do tej chwili, nie do polnocy.

## 4. Terminy krytyczne
Cztery stany:
1. official potwierdzony: `kind=official, confirmed=true` + `time` + `source_id` (+ opcjonalnie `confirmation`).
2. official niepotwierdzony: `kind=official, confirmed=false, time`; pokazywany jako oficjalny, nigdy jako "cel planu".
3. official bez znanej godziny: `kind=official`, brak `time` => status "sprawdz termin", bez odliczania.
4. cel planistyczny: `kind=plan_target`; moze wskazywac `relates_to` (termin official) i `buffer_min`.
- Bufor: tylko na plan_target z `relates_to`. Bezpieczny cel = czas official - bufor, liczony raz. Jesli `time` jest podany, nie moze byc pozniejszy niz official - bufor (walidator). Na official `buffer_min` jest zabronione (brak podwojnego odejmowania).
- Okno odprawy: `window_start`, `window_end` (informacyjnie) oraz `time` z `time_role` (`final_arrival` = ostateczny termin stawienia sie).
- Reczne wczesniejsze potwierdzenie: `state.manual_deadlines[id]` = {time, basis, timezone?, how, confirmed_at, note?} dla terminu official. Nie nadpisuje dowodu w pakiecie. Skraca: bezpieczny cel = min(oryginalny, reczny) - bufor planu (raz). Nigdy nie wydluza.

## 5. Zaleznosci i Next Action
- `depends_on`: wymaga statusu `done`. `skipped` NIE spelnia.
- `depends_on_settled`: spelnione przez `done` lub `skipped`; dozwolone wylacznie dla poprzednikow nie-HARD (pominiecie obowiazkowej czynnosci nie odblokowuje niczego).
- `order` to tylko kolejnosc wyswietlania, nie zaleznosc.
- Warunki czynnosci maja trzy wyniki: spelniony / niespelniony / nieznany. Niespelniony => czynnosc nie jest rekomendowana jako gotowa. `live_check` rozstrzyga tylko jawny `state.user_flags[flag]` (brak wpisu = nieznany). Nieznany (np. `live_check` bez flagi, nieznana faza) => Next Action zwraca "do sprawdzenia" z lista warunkow, nie "gotowe". Parametry wymagane przez typ warunku sa sprawdzane walidatorem.
- Kolejnosc Next Action: najpierw termin krytyczny w oknie ostrzegawczym (z podpowiedzia Plan B), potem pierwsza czynnosc z spelnionymi zaleznosciami i warunkami; pierwsza nieodhaczona pozycja nie jest dowodem stanu.

## 6. Plan B (deklaratywny, ograniczony)
Regula = `trigger` + `when` + `recommendation`.
- trigger: `delay`, `weather`, `family_energy`, `transport`, `unknown_stage`, `time_short`, `live_signal`, `travel_time`.
- when: `phase_in`, `delay_min_at_least`, `remaining_min_at_most` (wzgledem `relative_to_deadline_id` albo najblizszego aktywnego terminu), `family_energy_is` (jawny sygnal uzytkownika), `live_signals[]` (musza byc POTWIERDZONE w stanie), `route_id` + `travel_min_over` (porownanie z `state.travel_estimates` albo `route.est_minutes`; `est_kind=unknown` => brak wartosci => "sprawdz").
- recommendation: tekst decyzji, `keep/drop_activity_ids` (drop nigdy nie dotyczy HARD), `protect_deadline_ids`, `max_minutes_cap`, `action_link_id`, `switch_to_program_id` (lokalny program alternatywny).
- Programy: `programs[]` (kind main/alternate) to zestawy czynnosci dnia; alternatywny nie moze pominac czynnosci HARD programu podstawowego.
- Rozstrzyganie wielu aktywnych regul (deterministycznie): 1) `priority` malejaco, 2) regula z `day_id` przed globalna, 3) wiecej warunkow w `when` przed mniejsza liczba, 4) `id` rosnaco. Wynik: lista, pierwsza = glowna rekomendacja, reszta zwijana. Rekomendacje nigdy sie nie sumuja automatycznie.
- Brak danych: sygnal nieznany => regula nie odpala sie po cichu; silnik zwraca ja jako "do sprawdzenia" z lista brakujacych sygnalow; `unknown_stage` zawsze dostepna.
- Rownowaznosc z obecnymi 342 scenariuszami: PLANOWANA (nie wykonana). Patrz CR01_ODPOWIEDZI.md.

## 7. Dane podrozy (P1)
`routes[]` (z, do, srodek, `est_minutes`, `est_kind` estimate/confirmed/unknown, `cost` z walutą i kwalifikacja), `place.hours` + `hours_source_id`, `place.price_hint`, `place.menu_url` (tylko link), `activity.requirements[]` (wiek, wyposazenie bezpieczenstwa, rezerwacja, dokument), `activity.cost`, `programs[]`, `sources[]` z `live`, `max_age_days`, `verified_on`, `place.stay` + `local_address_slot` dla wielu noclegow. Zwykly tekst wystarcza tam, gdzie pole nie zmienia zachowania silnika.

## 8. Travel Hub, Emergency, Readiness
- `hub_links[].availability`: `internet_required`, `works_offline`, `local_wifi_only`, `unconfirmed`. Aplikacja wymaga `manual_launch` (instrukcji recznej). PWA nie wykrywa zainstalowanych aplikacji i niczego nie otwiera automatycznie.
- Telefony: pole `tel:` z poprawnym numerem (E.164 lub 3 cyfry), `kind=phone` wymaga tel:, a tel: nie wystepuje poza `kind=phone`. Kontakt ma `kind` i zrodlo; `emergency_services` wymaga zrodla ze statusem `verified`. Numerow nie wymyslamy.

## 9. Aktualizacja, migracja i rollback
Kolejnosc importu: walidacja -> porownanie -> podglad zmian -> zgoda -> zapis -> mozliwosc cofniecia.
- Zgodnosc: inny major `schema_version` lub `min_engine_version` > silnik => odrzucenie. `revision` <= aktualna => wymaga jawnej zgody. Inny `trip_id` => osobna podroz.
- Stan migruje po `activity.id`. Zmiana daty/opisu/godziny nie zmienia ID ani statusu. Istotna zmiana sensu => nowe ID i `replaces`; transfer statusu tylko po potwierdzeniu (silnik daje sugestie). Zmiana priorytetu/terminu/zaleznosci/dnia czynnosci juz oznaczonej => "konflikt" do potwierdzenia, status nietkniety.
- Czynnosci nieobecne w nowym pakiecie trafiaja do `orphaned` z ID, statusem, `reason` (`removed_by_import` / `removed_by_rollback`) i `package_revision`; wracaja do aktywnych, gdy czynnosc znow pojawi sie w pakiecie.
- Rollback: przywraca poprzedni pakiet, ale MIGRUJE BIEZACY stan (nie przywraca stanu sprzed importu). Postep wykonany po imporcie jest zachowany, nie istniejace w starszym pakiecie wpisy sa osierocone z powodem. Ponowne przejscie na nowszy pakiet je przywraca. Przechowywane sa dwie generacje pakietu (aktywna i poprzednia) plus reczny eksport do pliku.
- Zapis: dwufazowy (pakiet, stan, weryfikacja odczytu, potem pojedynczy zapis wskaznika `active`). Test z wstrzykiwaniem awarii przy kazdym zapisie potwierdza, ze poprzednia wersja pozostaje aktywna i nienaruszona. NIE deklarujemy atomowosci zapisu w realnej przegladarce przy zabiciu procesu: to wymaga testu na telefonie (UNVERIFIED). Uszkodzony pakiet jest wykrywany przez SHA-256 przy odczycie, a odczyt wraca do poprzedniej kopii.

## 10. Eksport obserwacji
`TRIP_FEEDBACK_SCHEMA.json`: kategorie bez zmian + `plan_b_rule_id`, `program_id`, `decision_reason`, `outcome` (helped/partly/no_effect/made_worse/unknown + tekst). Brak telemetrii i wspolrzednych GPS. UI pokazuje wpisy, uzytkownik moze je zredagowac lub wykluczyc przed zapisem (`buildFeedbackExport`), walidator odrzuca wspolrzedne i adresy e-mail w tekscie.

## 11. Pytania do Travel Architect (re-walidacja)
1. Czy cztery stany terminu (sekcja 4) i regula bufora liczonego raz odpowiadaja merytorycznym potrzebom? Czego brakuje (np. termin zalezny od godziny odlotu jako offset)?
2. Czy `time_role` (final_arrival/window_start/window_end/target) wystarcza do odprawy i zbiorek?
3. Czy rozstrzyganie regul (sekcja 6) jest akceptowalne i deterministyczne dla Waszych regul?
4. Czy dostarczycie material do testu rownowaznosci 342 scenariuszy (opis przypadkow bez prawdziwych danych) i pakiet Miami w postaci prywatnej do lokalnej weryfikacji?
5. Czy `programs[]` + `switch_to_program_id` wystarczaja na lokalne programy alternatywne? Czy potrzebny jest wiecej niz jeden poziom alternatywy?
6. Czy `requirements[]` (zwykly tekst z rodzajem) wystarcza dla warunkow udzialu i bezpieczenstwa transportu?
7. Czy semantyka rollbacku i orphaned (sekcja 9) jest zgodna z Waszym oczekiwaniem?

# TRIP_PACKAGE / TRIP_STATE: semantyka i migracja (PROPOSED, v1.0 draft 3)

Status: PROPOSED po Change Request 02 (draft 3; draft 2 = CR01). Nie ACCEPTED do czasu zgody Travel Architect i wlasciciela. Walidator: `tools/validate-package.mjs`, migracja: `src/migrate.mjs`, zapis/rollback: `src/store.mjs`.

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

## 11. Draft 3 (CR02): zasady normatywne
Draft 3 to minimalna korekta draftu 2. Ponizsze zasady maja pierwszenstwo przed starszym tekstem wyzej.

**A. Czas i terminy (rzeczywiste chwile)**
- Wszystkie porownania sa na chwilach (instant) w strefie IANA terminu/etapu albo na osobnej osi czasu statku (`ship_manual`). Osi sie nie miesza: cel planistyczny i jego termin official musza miec te sama podstawe (`basis`), inaczej walidator odrzuca (`relates_to` zmieszane osie).
- Efektywny cel = wczesniejszy z: jawny cel planu (`time`) oraz najwczesniejszy wiarygodny termin official minus `buffer_min` (RAZ). Wiarygodny = czas z pakietu albo wczesniejsze reczne potwierdzenie. Official bez znanego czasu: zostaje jawny cel planu z ostrzezeniem `official_needs_confirmation` (brak falszywej precyzji); brak obu => `needs_check`.
- `buffer_min` (bezpieczny margines liczony od official) to inna wielkosc niz `warn_min` (prog poziomu ostrzezenia `critical`); `warn_min` nigdy nie przesuwa celu. Poziomy: passed (<0), critical (<= warn_min), soon (<= max(180, 3*warn_min)), ok.
- Dzien biezacy: pasuje jeden dzien => ten; kilka => `ambiguous` (brak arbitralnego wyboru; rozstrzyga `state.current_day_id`, tylko spomiedzy kandydatow); zero => `outside`, albo `manual` gdy uzytkownik wskazal dzien. Zegar urzadzenia nie jest prawda: kotwica czasu (12 h), wykrycie skoku zegara (>5 min, w obie strony, `skewMs`) wylacza odliczanie z ostrzezeniem `device_clock_jumped`.
- Zmiana czasu statku przez armatora: `state.ship_time_change_epoch_ms`; reczne potwierdzenia terminow statku starsze niz ta chwila wymagaja ponownego potwierdzenia (`reconfirm_after_ship_time_change`).
- Reczne potwierdzenia (`manual_deadlines`) niosa `rev` terminu; zmiana `rev` w pakiecie uniewaznia je (`manual_confirmation_stale`).

**B. HARD i zaleznosci**
- Kazdy program dnia (rowniez podstawowy) zawiera wszystkie czynnosci HARD dnia. Czynnosc HARD nie zalezy od nie-HARD (ani przez `depends_on`, ani `depends_on_settled`): opcjonalna atrakcja nigdy nie blokuje bezpieczenstwa ani terminu krytycznego.
- Zaleznosc od czynnosci spoza wybranego wariantu jest ignorowana (raport `ignored_dependencies`): nie blokuje i nie pomija automatycznie.
- Termin krytyczny (critical/passed) zawsze poprzedza zwykla czynnosc; nieznany warunek czynnosci nie-HARD nie przeslania gotowej czynnosci HARD.

**C. Swiezosc, zakres, LIVE**
- Wpis stanu jest UNKNOWN (nie true/false), gdy: starszy niz limit (`signal_policy`, domyslnie live 60 min, trasa 30 min, energia rodziny 180 min, kontrola 120 min lub `check.max_age_min`), z przyszlosci (>5 min), z innego dnia, bez zakresu dnia, albo dla innej rewizji obiektu (`rev`). Silnik zwraca wtedy regule/czynnosc jako "do sprawdzenia" z powodem (`stale`, `other_day`, `scope_unknown`, `stale_revision`, `missing`).
- Szacunek trasy z pakietu nie jest wynikiem biezacym: liczy sie tylko, gdy regula ma `when.accept_planning_estimate=true` (wynik oznaczony `planning_estimate`).
- `live_check` wskazuje `check_id` (kontrola `kind=live`) i rozstrzyga wylacznie swiezy `state.check_results[id].result` (met/unmet/unknown). `remaining_min_at_least` wskazuje `deadline_id` (warunku albo czynnosci).
- Kolejnosc Plan B: `rank_class` safety przed normal, potem `priority`, dzien przed globalna, wiecej warunkow, `id`. Jeden poziom alternatywy: program alternatywny nie ma wlasnych alternatyw.

**D. Referencje**
- ID faz unikalne w calym pakiecie (rowniez w stanie `day_phase`). `activity.deadline_id` musi wskazywac termin tego samego dnia i etapu dozwolonego dla dnia. Regula przelaczajaca program wymaga `day_id` i programu tego dnia. Termin official z `confirmed=true` wymaga zrodla `verified`/`reported` i godziny.

**E. Emergency (zakres)**
- `emergency[].applies_to` = {`stage_ids`, `country_codes`}; `stage.country` (ISO-3166 alfa-2). Nie ma numeru uniwersalnego. Gdy etap/kraj nieznany (dzien wieloetapowy bez wybranej fazy), silnik zwraca `needs_choice` z lista krajow/etapow i NIE zwraca zadnego numeru; GPS nie jest uzywany. Nakladajace sie zakresy z roznymi numerami dla tego samego scenariusza sa odrzucane przez walidator.

**F. Wymagania bezpieczenstwa**
- `requirements[]` z `blocking=true` wymaga `check_id` (kontrola `kind=requirement`). Czynnosc/program jest dopuszczalny tylko, gdy wynik jest `met` i swiezy; `unmet` blokuje (`requirement_unmet`; Plan B odrzuca program: `rejected`), `unknown` => "do sprawdzenia". Sam tekst nigdy nie czyni wariantu gotowym.
- `activity.route_id` (transport): trasa czynnosci; `cost.basis` jawna (per_person/per_family/per_ride/other).

**G. Migracja stanu powiazanego**
- Przy imporcie i rollbacku potwierdzenia powiazane z obiektem pakietu (`manual_deadlines`, `travel_estimates`, `check_results`, `active_program`, `day_phase`, `live_signals`, `family_energy`, `current_day_id`) sa uniewazniane, gdy obiekt zniknal (`object_removed`), zmienila sie jego `rev`/znaczenie (`meaning_changed`) albo zniknal dzien (`scope_removed`). Trafiaja do `stale_confirmations` (wglad, nie obowiazuja) i do raportu `invalidated`. Gdy przy rollbacku znaczenie sie zgadza, wracaja (`revalidated`).
- Osierocona czynnosc: `orphan_reason` (removed_by_import/removed_by_rollback) i niezalezny `skip_reason` (powod pominiecia przez uzytkownika), przywracany przy powrocie czynnosci.

## 12. Pytania do Travel Architect (re-walidacja draftu 3)
1. Czy `warn_min` jako prog poziomu (osobno od bufora) i regula "wczesniejszy z celu planu i official-bufor" odpowiadaja potrzebom?
2. Czy domyslne limity swiezosci (60/30/180/120 min) sa rozsadne czy podac inne w `signal_policy`?
3. Czy `needs_choice` dla Emergency (bez numeru przy nieznanym miejscu) jest wystarczajace?
4. Czy macierz 342 w wersji zanonimizowanej (struktura, nie tresc) wystarcza jako dowod ksztaltu, a rownowaznosc z prawdziwym pakietem zostaje do lokalnego testu?
5. Czy `accept_planning_estimate` jako jawna zgoda reguly na szacunek planistyczny jest wlasciwa polityka?

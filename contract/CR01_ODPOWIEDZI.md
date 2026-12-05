# Odpowiedzi na Change Request 01 (punkt po punkcie)
Samoocena wykonawcy; dowody to testy w tym repo (`npm test`, 130 zielonych) i pliki kontraktu. "Ograniczenie" = czego dowod nie obejmuje.

## P0-A Model czasu
- Wiele stref w dniu: czynnosc ma `date/timezone/end_date/end_timezone`; walidator liczy koniec > start jako chwile (testy: "start 20:00 Chicago, koniec 10:00 Warszawa nastepnego dnia" akceptowany; "koniec wczesniejszy niz start w absolutnym czasie mimo pozniejszej godziny scennej" odrzucony; przyklad: lot Warszawa -> Chicago w dniu d0).
- Czas portu vs statku: osobne etapy, `ship_manual` tylko w kontekscie `ship`, walidator odrzuca mieszanie (3 testy).
- Polnoc, zmiana strefy, nieznany czas statku, zmiana zegara urzadzenia: SPECYFIKACJA (sekcja 3) i model stanu (`time_anchors`). Implementacja i testy tych zachowan w silniku wykonawczym: NASTEPNY PR (szkic czasu istnieje, wymaga dostosowania do draft 2). Ograniczenie: dzis udowodniona jest tylko walidacja kontraktu, nie dzialanie silnika.
- Telefon nie jest niejawna prawda: dzien biezacy z chwili przeliczonej na strefe dnia (specyfikacja; test silnika w nastepnym PR).
## P0-B Terminy
- Cztery stany: official potwierdzony / niepotwierdzony / bez godziny / plan_target (schemat + przyklad: dl-d0-checkin, dl-d2-slot, dl-d3-allaboard, dl-d1-return). Testy: confirmed wymaga godziny i zrodla; plan_target nie bywa confirmed.
- Okno odprawy i ostateczny termin: `window_start/end` + `time_role` (test odwroconego okna).
- Bufor raz: `buffer_min` zabroniony na official; cel liczony od official; test "pozniejsza niz termin oficjalny minus bufor".
- Reczne wczesniejsze potwierdzenie: `state.manual_deadlines` z podstawa czasu, data, sposobem; nie nadpisuje pakietu (test schematu stanu). Samo skracanie celu w silniku: nastepny PR.
- Nieznany termin: `time` opcjonalne, fikcyjne odliczanie zabronione w specyfikacji; zachowanie UI w nastepnym PR.
## P0-C Zaleznosci i Next Action
- `depends_on` (done) vs `depends_on_settled` (done|skipped, nie-HARD): testy walidatora (HARD odrzucony, ten sam id w obu odrzucony). Kolejnosc `order` nie jest zaleznoscia (specyfikacja sekcja 5).
- Trzy wyniki warunku i "do sprawdzenia": specyfikacja + wymagane parametry warunkow (test CR01-6). Rekomendacja Next Action: nastepny PR.
## P0-D Plan B
- Elementy minimalne z CR: termin odniesienia (`relative_to_deadline_id`), zestaw zastepczy (`programs`, `switch_to_program_id`), LIVE (`live_signals` potwierdzane w stanie), energia (`family_energy_is`), czas przejazdu (`routes`, `travel_min_over`), deterministyczne rozstrzyganie (specyfikacja 6), brak danych => "sprawdz". Przyklad fikcyjny: przejazd > 75 min lub potwierdzona blokada drogi => program alternatywny (pb-d1-far, pb-d1-road).
- Walidacja parametrow regul i ochrony HARD: 15 testow.
- Test rownowaznosci 342 scenariuszy: NIE WYKONANY. Wymaga (a) pakietu Miami w prywatnej postaci od Travel Architect oraz (b) opisu scenariuszy; wykonam lokalnie, bez wynikow w CI. Zadnego pokrycia nie zakladam.
## P0-E Migracja i rollback
- Rollback migruje BIEZACY stan (test "rollback zachowuje biezacy stan", wlacznie z ponownym przejsciem na nowszy pakiet).
- Orphaned z ID, powodem i rewizja; powrot po przywroceniu (testy).
- Stabilne ID przy zmianie opisu/godziny (test); `replaces` tylko sugestia transferu (test).
- Atomowosc: NIE deklarowana. Test z wstrzykiwaniem awarii przy kazdym zapisie (3 kroki) pokazuje, ze poprzednia wersja zostaje aktywna; SHA-256 wykrywa uszkodzony pakiet. Ograniczenie: symulacja pamieci, nie realny localStorage/IndexedDB przy zabiciu procesu: UNVERIFIED do testu na telefonie.
## P1 Dane podrozy
Trasy, srodek i czas, koszt z waluta, godziny otwarcia, gastronomia (price_hint, menu_url), warunki udzialu (`requirements`), programy alternatywne, zrodla LIVE (juz byly), wiele noclegow (`local_address_slot`, `stay`): w schemacie i przykladzie. Bez modulu budzetu, bez silnika tras.
## Travel Hub / Emergency / Readiness
Rzeczywista walidacja URL (https z hostem, geo z zakresem, tel jako numer), `availability`, `manual_launch`, numer alarmowy z weryfikowanym zrodlem: testy. Ograniczenie: poprawnosc konkretnego numeru alarmowego dla kraju podrozy to tresc od Travel Architect; walidator sprawdza forme i zrodlo, nie prawdziwosc.
## Walidator semantyczny
Wszystkie 12 przypadkow z CR (testy CR01-1 .. CR01-12) plus konflikty etap/dzien/faza/kontekst/termin. Kod w PR (`tools/validate-package.mjs`, `test/`); poprzednio nie byl dolaczony do HANDOFF.
## Eksport obserwacji
`TRIP_FEEDBACK_SCHEMA.json`, pola Plan B, redakcja i wykluczanie przed eksportem, brak GPS i e-maili: 4 testy. Ograniczenie: UI podgladu jeszcze nie istnieje.
## Prywatnosc / plan prac
Zasada slotow adresowych zaakceptowana i wymuszona walidatorem. Skaner prywatnosci w CI. Osobny origin i kontrola aktualizacji kodu: decyzja wlasciciela, bez zmian. Zakres przed 9 XII: stara PWA bez zmian strukturalnych, awaryjnie prywatny przewodnik.

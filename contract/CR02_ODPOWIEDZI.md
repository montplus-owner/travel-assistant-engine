# Odpowiedzi na Change Request 02 (punkt po punkcie)
Samoocena wykonawcy. Dowod = test w repo (`npm run check`: skan prywatnosci + 222 testy) albo plik kontraktu. "Ograniczenie" = czego dowod nie obejmuje. Dane wylacznie fikcyjne.

## Przypadki wskazane przez recenzenta
- 12 przypadkow brzegowych CR01 (8 przechodzilo, 4 nie): wszystkie odrzucane/akceptowane zgodnie z oczekiwaniem: `test/package-validation.test.mjs` (CR01-1..12) + `test/cr02-validator.test.mjs`.
- 3 przypadki terminow: `dl-d0-leave` time=16:00 tz=America/Chicago (A1 odrzucony: rzeczywista chwila po official-bufor), `date=2030-05-10` (A2 odrzucony), `relates_to dl-d3-allaboard` z innej osi czasu (A3 odrzucony); poprawny kontrprzyklad A4 akceptowany.
- ID faz powtorzone miedzy etapami (D1, D2), `a-d0-checkin` z `deadline_id=dl-d3-aboard` (D3), regula przelaczajaca program bez `day_id` (D4), `a-d1-return` usuniety z obu programow (B1, B2): odrzucane.
- Przyklad stanu: epoka kotwicy statku zgodna (test "stan przykladowy: kotwica statku zgodna").

## P0-A Czas i terminy
- Rzeczywiste chwile miedzy strefami/dniami: `src/time.mjs`, testy "multistrefowy dzien", "ta sama chwila..."; walidator porownuje chwile.
- Efektywny cel = wczesniejszy z celu planu i (official - bufor raz): test "bufor odjety RAZ", "reczne wczesniejsze potwierdzenie skraca", "reczny pozniejszy nie wydluza". Official bez czasu => cel planu + ostrzezenie, brak obu => `needs_check` (testy "official niepotwierdzony/nieznany", "official bez godziny").
- Bufor != prog ostrzezenia: `warn_min`, test "bufor a prog ostrzezenia to dwie rozne wartosci".
- Niejednoznaczny/brak dnia: `selectDay` zwraca `ambiguous`/`outside`/`manual`, nie wybiera "na oko" (3 testy).
- Zegar urzadzenia w obie strony: test "skok zegara urzadzenia w obie strony"; cofniecie wzgledem kotwicy, niezgodnosc, wygasniecie (testy kotwicy).
- Zmiana czasu statku przez armatora: test "zmiana czasu statku... ponowne potwierdzenie".
- Ograniczenie: zmiana czasu letniego w oknie waznosci kotwicy statku (12 h) nie jest modelowana; skok zegara wymaga, by UI dostarczal `skewMs` (nie ma jeszcze UI).

## P0-B HARD i zaleznosci
- HARD w kazdym programie (rowniez podstawowym), HARD nie zalezy od nie-HARD: testy B1-B4 walidatora.
- Zaleznosc od czynnosci spoza wariantu: nie blokuje, nie pomija automatycznie, raportowana (`ignored_dependencies`): test "zaleznosc od czynnosci spoza wybranego wariantu".
- Opcjonalna atrakcja nie blokuje bezpieczenstwa: test "opcjonalna czynnosc o nieznanym warunku nie przeslania HARD"; termin krytyczny zawsze pierwszy.

## P0-C Swiezosc, zakres, LIVE
- `live_signals`, `travel_estimates`, `family_energy`: stary/z innego dnia/bez zakresu/inna rewizja => UNKNOWN i "do sprawdzenia" (testy PB: LIVE, energia, trasa przeterminowana/stara rewizja).
- Szacunek pakietu nie jest wynikiem biezacym; tylko z `accept_planning_estimate` (2 testy).
- `remaining_min_at_least` ma `deadline_id`; `live_check` wiaze sie z wynikiem kontroli (`check_id`) (testy C1-C3, "kontrola LIVE", "check: wynik tylko jawny, swiezy...").
- Priorytet bezpieczenstwa nad liczbowym: `rank_class` (test "reguly bezpieczenstwa ... pierwszenstwo"); jeden poziom alternatywy (specyfikacja 11C, schemat: program alternatywny bez wlasnych alternatyw).

## P0-D Referencje
- ID faz unikalne (rowniez dla stanu), `activity.deadline_id` spojne z dniem/etapem, regula programu z `day_id`, official `confirmed` z niezweryfikowanym zrodlem odrzucony (D1-D5).

## P0-E Emergency
- Zakres etapem/krajem, brak numeru uniwersalnego; kontekst nieznany => `needs_choice` bez numeru, bez GPS; jawny wybor kraju/miejsca; nakladajace sie zakresy z roznymi numerami odrzucone (testy EMERGENCY x3, E1, E2).
- Ograniczenie: numery w przykladzie sa fikcyjne; prawdziwe dane i weryfikacje zrodel dostarcza Travel Architect.

## P0-F Wymagania bezpieczenstwa
- `blocking` wymaga `check_id`; wynik met/unmet/unknown decyduje; tekst sam nie czyni wariantu gotowym; program niedopuszczalny odrzucany w Plan B (testy NEXT wymaganie blokujace, PB program niedopuszczalny, F1, F2). Wymaganie tekstowe bez `blocking` dozwolone (F3).

## Minimalne poprawki uzytecznosci
- `route_id` na czynnosciach transportowych (T1), jawna podstawa kosztu `cost.basis` (T2-T4).

## Rollback i migracja stanu powiazanego
- Uniewaznianie przy zmianie `rev`/usunieciu obiektu/dnia, `stale_confirmations`, `revalidated` przy rollbacku, `skip_reason` niezalezny od `orphan_reason`: `test/cr02-migration.test.mjs` (7 testow).
- Ograniczenie (NIE ZWERYFIKOWANE): atomowosc zapisu i rollback w prawdziwej przegladarce przy zabiciu procesu; mamy tylko test z wstrzykiwaniem bledu (symulacja). Wymaga testu na telefonie po powstaniu UI.

## Macierz 342
- Zanonimizowany odpowiednik ksztaltu: 38 par (dzien, faza) x 3 poziomy energii x 3 budzety czasu = 342, wygenerowany dla fikcyjnego 12-dniowego pakietu (`test/plan-b-matrix.test.mjs`): zawsze jest decyzja, czas krotki daje termin krytyczny i regule safety, energia low => program alternatywny, energia nieznana => "do sprawdzenia", zadna rekomendacja nie odpuszcza HARD, odpowiedniki dwoch kontroli tresci starego testu.
- Odpowiedz na pytanie recenzenta: energie starego silnika low/mid/good mapuja sie w kontrakcie na low/ok + "nie wpisano" (UNKNOWN); to swiadoma zmiana ksztaltu.
- Ograniczenie: NIE jest to dowod rownowaznosci z prawdziwym pakietem Miami (stary test sprawdzal tylko niepustosc decyzji, https i 2 tresci). Porownanie z prawdziwymi danymi: lokalnie, poza repo i CI, po zgodzie.

## Nadal otwarte
UI, importer (dopiero po ACCEPTED), test Android/przegladarka (atomowosc, PWA), rownowaznosc z prawdziwym pakietem, DST w oknie kotwicy statku.

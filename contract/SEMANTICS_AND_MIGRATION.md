# TRIP_PACKAGE / TRIP_STATE: semantyka i migracja (PROPOSED, v1.0)

Status: PROPOSED. Nie ACCEPTED, dopoki Travel Architect nie zatwierdzi. Importer NIE jest implementowany.

## 1. Zasady nadrzedne
- Pakiet jest czystymi danymi. Silnik nie wykonuje kodu z pakietu, nie renderuje HTML (tylko textContent), odrzuca nieznane pola (additionalProperties:false), klucze __proto__/constructor/prototype i URL inne niz https:, tel:, geo:.
- Pakiet jest prywatny (Drive + telefon). Nie zawiera: adresow noclegu (uzyj `place.local_address_slot` i pola na telefonie), numerow rezerwacji, paszportow, kart, hasel, kodow wejscia, polisy, nazwisk.
- Stan (TRIP_STATE) jest oddzielony od pakietu. Aktualizacja pakietu nigdy nie nadpisuje stanu.
- Limity: plik <= 2 MB, tablice maxItems wg schematu, tekst <= 600 znakow.

## 2. Rozroznienia (jak silnik je realizuje)
| Zasada | Realizacja |
|---|---|
| Planowane != potwierdzone | `deadline.kind` (official/plan_target) + `confirmed`. confirmed=false => UI pisze "cel planu", bez twierdzenia o terminie urzedowym. `time_kind=official` wymaga `source_id`. |
| Lokalizacja != etap | Etap wybiera uzytkownik (`day_phase`). GPS tylko informuje o wieku i dokladnosci pozycji, nie zmienia etapu ani statusu. |
| Brak danych != brak ryzyka | Nieznany etap/czas => `pb-unknown` (regula `unknown_stage`) i komunikat "brak danych", nie cisza i nie zero. |
| Czas != wykonanie | Tylko uzytkownik zmienia status czynnosci. Odliczanie nigdy nie odhacza. |
| Akceptacja planu != zgoda na transakcje | Pakiet nie ma pol platnosci/rezerwacji; linki sa tylko do reczniego otwarcia. |
| Plan B != automatyczna zmiana | `recommendation` to tekst + listy id. Silnik pokazuje, nic nie zmienia. Regula nie moze wskazac czynnosci HARD w `drop_activity_ids` (walidator). |

## 3. Czas
- Czynnosci i terminy maja czas scienny HH:MM w strefie dnia (`day.timezone`). Brak epoch w pakiecie.
- Etap `ship_manual`: odliczanie tylko przy waznym `ship_time_anchor` (<= 12 h). Bez niego: "czas statku nieznany", brak odliczania.
- Dzien biezacy wyznacza silnik z zegara urzadzenia przeliczonego na `day.timezone`; poza zakresem dat pakietu: tryb podgladu (jawna etykieta PODGLAD). Uzytkownik moze recznie wybrac dzien.
- `manual_deadlines` (np. wczesniejszy all-aboard) skraca cel: efektywny cel = min(deadline.time, manual - buffer). Nigdy nie wydluza.
- Przejscie przez polnoc: termin nalezy do dnia `deadline.day_id`; odliczanie liczy minuty do tego terminu w strefie dnia, nie do polnocy.

## 4. Next Action (wybor kolejnej czynnosci)
1. Najblizszy niezamkniety termin krytyczny (HARD / official) w biezacym etapie, z remaining <= bufor => priorytet i skrot do Plan B.
2. W przeciwnym razie pierwsza czynnosc w kolejnosci (`order`/start), ktorej `depends_on` sa done lub skipped i warunki spelnione albo "warunkowa".
3. Pierwsza nieodhaczona pozycja NIE jest dowodem aktualnego stanu; UI pokazuje wybrany etap i pozwala oznaczyc czynnosc bezposrednio.

## 5. Aktualizacja pakietu (import)
Kolejnosc: walidacja (rozmiar, JSON, schemat, semantyka, URL, prywatnosc heurystycznie) -> porownanie z aktualnym -> PODGLAD ZMIAN -> zgoda uzytkownika -> zapis atomowy -> mozliwosc cofniecia.
- Zgodnosc: `schema_version` major inny niz silnik => odrzucenie z komunikatem. `min_engine_version` > wersja silnika => odrzucenie ("zaktualizuj aplikacje"). Nieznane pola => odrzucenie (nie ignorowanie).
- `revision` <= aktualna dla tego `trip_id` => ostrzezenie i wymagana jawna zgoda ("starsza/ta sama rewizja"). Inny `trip_id` => osobna podroz (wiele podrozy: lista, jedna aktywna).
- Podglad zmian pokazuje: dodane / usuniete / zmienione czynnosci (tytul, godzina, priorytet), zmienione terminy (osobno official vs plan_target), zmienione reguly Plan B, liczbe wpisow stanu, ktore stana sie osierocone.
- Postep: dopasowanie po `activity.id`, nigdy po tytule/dacie. Zmiana tytulu/godziny zachowuje status. Czynnosc usunieta => wpis do `orphaned` (zachowany, w eksporcie, poza UI). Czynnosc dodana => `pending`. Czynnosc przeniesiona do innego dnia zachowuje status. Konflikt (status zmieniony lokalnie, a pakiet zmienil czynnosc istotnie: priorytet, termin) => oznaczenie "zmieniona po Twoim odhaczeniu" i potwierdzenie przez uzytkownika.
- Zapis: nowy pakiet zapisywany pod kluczem tymczasowym, po weryfikacji hasha przelaczany wskaznikiem `active`. Przerwanie zapisu zostawia poprzedni aktywny pakiet nietkniety.
- Cofniecie: przechowywana jest 1 poprzednia kopia pakietu + stan sprzed importu (do czasu nastepnego udanego importu lub jawnego usuniecia). Plus niezalezny eksport pakietu do pliku na telefonie.
- Brak lokalnego zapisu (tryb prywatny/blokada): czytelny komunikat; pakiet i stan zyja w pamieci sesji, z przyciskiem eksportu.

## 6. Eksport
- Pakiet (kopia), stan (TRIP_STATE) i obserwacje (feedback) jako osobne pliki, pobierane recznie. Uzytkownik widzi zawartosc przed zapisem. Brak telemetrii i automatycznej wysylki. `include_gps` zawsze false.
- Odtworzenie: import TRIP_STATE.json z tym samym `trip_id`. Rewizja pakietu inna niz w stanie => zwykla migracja z sekcji 5.

## 7. Co silnik robi z obecnymi regulami Miami (do przeniesienia, nie kopiowane tu)
Dzis czesc regul jest zakodowana w execution.js/app.js na numery dni (np. cele wyjazdu na portach, zbiorki wycieczek, show). W kontrakcie maja byc: `deadlines[]` (cel/official, strefa, bufor, fazy), `plan_b_rules[]` (trigger + when + recommendation) i `stages[]` z fazami. Tresc i godziny dostarcza Travel Architect w prywatnym pakiecie. Ja ich nie zmieniam.

## 8. Pytania do Travel Architect (do weryfikacji kontraktu)
1. Czy `deadline` (kind/confirmed/basis/buffer/applies_in_phases) wystarcza do wszystkich krytycznych terminow podrozy (lot, odprawa, all-aboard, zbiorki)? Czego brakuje (np. termin zalezny od innego terminu, offset od godziny odlotu)?
2. Czy `plan_b_rules` (trigger: delay/weather/family_energy/transport/unknown_stage/time_short; when: fazy, opoznienie, pozostaly czas) pokrywa obecne 342 scenariusze Plan B? Podaj przypadki, ktore sie nie mieszcza.
3. Czy typy kontekstu i hub_links (preparation/airport/city/ship/port/emergency) i dozwolone schematy URL (https/tel/geo) wystarcza dla zaplanowanych aplikacji? Czy potrzebny inny rodzaj skrotu?
4. Czy warunki czynnosci (phase_is, phase_not, remaining_min_at_least, user_flag, live_check) wystarcza, czy potrzebne np. okna czasowe otwarcia?
5. Czy stabilne ID (`a-d2-checkin`) da sie generowac niezmiennie miedzy rewizjami, a przy zmianie sensu czynnosci nadawac nowe ID?
6. Czy pakiet moze pominac adresy noclegu i polegac na `local_address_slot` + polach na telefonie? Czy sa inne dane do trzymania lokalnie, nie w pakiecie?
7. Czy semantyka z sekcji 2 (rozroznienia) i 3 (czas, all-aboard skraca cel) jest zgodna z intencja merytoryczna?
8. Czy pakiet ma zawierac dane do eksportu obserwacji (`feedback_export.kinds`), czy Travel Architect chce innych rodzajow?

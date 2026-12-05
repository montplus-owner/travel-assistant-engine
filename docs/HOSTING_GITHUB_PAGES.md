# Hosting na GitHub Pages: plan wdrozenia (wymaga zgody wlasciciela)

Nic nie zostalo opublikowane. Ten dokument opisuje, co zostanie wdrozone po Twojej zgodzie.

## Adres i zakres
- Adres docelowy: `https://montplus-owner.github.io/travel-assistant-pwa/` (aplikacja: `.../travel-assistant-pwa/app/index.html`, strona glowna przekierowuje).
- Publikowane pliki (24, biala lista w `scripts/build-release.mjs`): `app/*` (12 plikow), `src/*.mjs` (6), `tools/*.mjs` (4), `index.html`, `README.md`, `release-manifest.json`. Nie ma tam: pakietu przykladowego, kontraktu, testow, dokumentacji, historii, starego przewodnika Miami.
- Repozytorium dystrybucyjne: nowe, publiczne, z jednym commitem na wydanie. Bez historii repozytorium developerskiego.

## Kontrole wykonane lokalnie (na buildzie wydania)
- `node scripts/verify-release.mjs dist`: dokladna lista plikow, hashe SHA-256, Subresource Integrity dla `boot.js` i `main.js`, brak e-maili, brak map zrodel, brak `skipWaiting`, CSP z `connect-src 'none'`.
- Skan prywatnosci na `dist`: OK.
- Test w przegladarce (22 kontrole) uruchomiony na buildzie wydania, rowniez pod podsciezka `/travel-assistant-pwa/`: 22/22. Obejmuje zerowy ruch sieciowy przy imporcie, tryb offline, migracje service workera, kopie zapasowa.
- Ograniczenie: SRI obejmuje dwa skrypty wejsciowe; pozostale moduly sa weryfikowane skrotami z `release-manifest.json` przy wydaniu, nie w czasie dzialania.

## Izolacja originu (WAZNE)
- Wszystkie strony projektowe GitHub Pages konta `montplus-owner` maja ten SAM origin `https://montplus-owner.github.io`. Sciezka URL nie jest granica: kazda inna strona Pages tego konta (albo repo `montplus-owner.github.io`) mogla by odczytac `localStorage` tej aplikacji (plan, postep, adresy).
- Z tej sesji nie moge zobaczyc innych repozytoriow konta. **Wlasciciel musi sprawdzic**, czy zadne inne repozytorium nie ma wlaczonych Pages i czy nie istnieje repo `montplus-owner.github.io`. Starszy przewodnik Miami (`montplus-HQ`) jest na innym koncie, wiec ma inny origin.
- Silniejsza opcja bez kosztu: zalozyc nowa darmowa organizacje tylko dla tej aplikacji (wlasny origin `ORG.github.io`). Zalecane, jesli konto `montplus-owner` hostuje albo bedzie hostowac cokolwiek innego.
- Dane lokalne nie sa szyfrowane. Aplikacja nie wysyla niczego w siec (CSP `connect-src 'none'`).

## Wycofanie wydania
1. W repozytorium dystrybucyjnym: przywroc poprzedni commit (`git revert` i push) albo wylacz Pages (Settings > Pages > None).
2. Telefony: poprzednia wersja service workera laduje sie jako nowa i czeka do ponownego otwarcia aplikacji. Plan i postep nie sa dotykane (osobne klucze lokalne, wersjonowany cache).
3. Awaryjnie: odinstaluj aplikacje z telefonu po zrobieniu "Pelnej kopii".

## Co musisz kliknac
1. GitHub > New repository: `travel-assistant-pwa`, **Public**, bez README i bez licencji (pusty). Sesja nie moze tworzyc repozytoriow.
2. Dodaj repozytorium do projektu (tak jak poprzednio), zebym mogl wgrac pierwsze wydanie.
3. Settings > Pages > Deploy from a branch > `main` / root (to tez klikasz Ty).
4. Powiedz "publikuj" po przejrzeniu tego dokumentu.

## Ustalenie wymagajace Twojej uwagi
Repozytorium developerskie `montplus-owner/travel-assistant-engine` jest widoczne w API jako **publiczne** (`visibility: public`, `has_pages: true`), choc mialo byc prywatne. Zawiera tylko dane fikcyjne, ale to nie to, co zakladalismy. Nic nie zmienilem (uprawnienia to Twoja decyzja). Sprawdz Settings > General > Danger Zone i ustaw Private, jesli ma byc prywatne. Pamietaj, ze ewentualne Pages tego repo dzialaloby na tym samym originie.

# SlashClient na Androida

Aplikacja ze Sklepu Play to aplikacja na telefon ze strony (`server/web/app`, https://slashclient.pl/app/)
w Trusted Web Activity: Chrome pokazuje ją na pełnym ekranie, z ikoną, powiadomieniami i bez paska adresu.
Nowe funkcje aplikacji na telefon trafiają do graczy razem z wdrożeniem serwera – paczkę do Sklepu Play
buduje się od nowa tylko przy zmianie ikony, nazwy albo ustawień tego projektu.

## Czego trzeba

- JDK 21 lub nowszy (`JAVA_HOME`). Aplikacja działa od Androida 7.0 (minSdk 24).
- Android SDK z `platforms;android-36` i `build-tools;36.0.0` (`ANDROID_HOME` albo `sdk.dir` w `local.properties`).

## Klucz do wysyłania (upload key)

Raz, poza repo (np. `D:\Klucze\slashclient-upload.jks`), i zrób kopię w bezpiecznym miejscu:

```
keytool -genkeypair -v -keystore D:\Klucze\slashclient-upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
```

Ścieżkę i hasło wpisz w `%USERPROFILE%\.gradle\gradle.properties` (nie w repo):

```
SLASHCLIENT_ANDROID_KEYSTORE=D:/Klucze/slashclient-upload.jks
SLASHCLIENT_ANDROID_KEYSTORE_PASSWORD=…
SLASHCLIENT_ANDROID_KEY_ALIAS=upload
```

Z Podpisywaniem aplikacji przez Google Play zgubiony klucz do wysyłania da się wymienić przez pomoc Google,
ale lepiej go nie gubić.

## Budowanie

```
cd android
./gradlew bundleRelease
```

Paczka: `app/build/outputs/bundle/release/app-release.aab`. Przed każdym kolejnym wysłaniem podbij
`versionCode` (i `versionName`) w `app/build.gradle`.

## Pierwsze wydanie w Play Console

1. Załóż konto dewelopera (https://play.google.com/console, jednorazowo 25 USD) i potwierdź tożsamość.
   Konto osobiste wymaga zamkniętych testów z co najmniej 12 testerami przez 14 dni przed produkcją.
2. „Utwórz aplikację”: nazwa SlashClient, język domyślny polski, aplikacja, bezpłatna.
3. Karta w sklepie: teksty i grafiki z `store/listing.md` i `store/` (osobno polski i angielski).
4. Treść aplikacji: polityka prywatności, usuwanie konta, grupa docelowa, klasyfikacja, bezpieczeństwo
   danych – odpowiedzi są w `store/listing.md`.
5. Testy → Testy zamknięte: nowa ścieżka, wyślij `app-release.aab`, dodaj testerów (lista e-maili lub grupa Google).
6. **Integralność aplikacji → Podpisywanie aplikacji:** skopiuj „Odcisk cyfrowy certyfikatu SHA-256” klucza
   podpisywania aplikacji i wpisz go w panelu admina: Ustawienia → Powiadomienia na telefon →
   „Aplikacja Android: odciski klucza”. Sprawdź https://slashclient.pl/.well-known/assetlinks.json.
   Bez tego aplikacja działa, ale z paskiem adresu u góry.
7. Po testach: Produkcja → nowe wydanie z tą samą paczką.

## Grafiki

`npx electron scripts/make-play.cjs` (z katalogu głównego) robi ikonę do sklepu, grafikę promocyjną,
zrzuty z podpisami (`store/screenshots/pl|en`) z surowych zrzutów w `store/raw` oraz ikony aplikacji
w `app/src/main/res`.

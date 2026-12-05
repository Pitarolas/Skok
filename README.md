# Skok

Gra towarzyska na telefony dla 4–7 osób: nocny napad na skarbiec pod sopockim hotelem, a w ekipie ukrywa się kret.

Gra działa w przeglądarce. Jedna osoba zakłada pokój (na telefonie albo jako ekran stołu na tablecie lub telewizorze), a reszta dołącza kodem lub kodem QR.

## Wersja 0.1

- lobby z kodem QR, ustawienia (długość, trudność, liczba pytań), wariant 4-osobowy
- role, plan szefa z trasą cichą lub głośną, głosowanie, alarm i łup
- minigry: Sejf, Wiercenie, Kamery oraz pytanie z osią liczbową
- sabotaż kreta, furgonetka z podglądem i wiadomością, raport ochrony z analizą zakłóceń
- narada z wnioskiem o wyrzucenie, finałowe wskazanie kreta
- ekran stołu, powrót do gry po rozłączeniu, wznowienie gry przez gospodarza

## Technika

- statyczna strona (GitHub Pages), bez kompilacji
- połączenie WebRTC przez [PeerJS](https://peerjs.com/) i jego publiczny serwer zestawiania połączeń
- stan gry trzyma urządzenie gospodarza (`engine.js`), interfejs i sieć w `app.js`

## Testy

- `node test/sim.js 300` – symulacja partii z botami
- `python3 test/e2e.py` – partia w przeglądarce na lokalnym transporcie (`?local` = wszystkie karty w jednej przeglądarce)

# Kierunek wyglądu (unslop) — ustalony 29.11.2026

Stan: **wdrożone 29.11** (gałąź `redesign-ui`): ciepły grafit, jeden akcent, ikony lucide (`js/icons.js`), liczby mono, zdania zamiast WIELKICH LITER, jeden toast naraz (w panelu w rogu).
Zmieniamy tylko CSS, ikony i teksty. Funkcje, kolejność ekranów i logika zostają.

## Kierunek

- **Produkt:** gra giełdowa dla harcerzy-studentów — telefon w ręce, projektor w sali po zmroku.
- **Charakter:** rzeczowa, terenowa, z przymrużeniem oka.
- **Świat:** wieczór przy ognisku i tablica kursów. Ciepły grafit na tłach, akcent płomienia/latarki
  (obecny żółto-bursztynowy) tylko na głównej akcji i jednej ważnej liczbie.
- **Momenty:** wykres kursów na projektorze (indeks prowadzi, drużyny ciche w tle) i duża wartość portfela na telefonie.
- **Sygnatura:** kursy cyfrą mono jak na tablicy giełdowej, ze zmianą ▲▼ w procentach — wszędzie tak samo.

## Audyt (co poprawić)

- Emoji jako ikony: dolne menu gracza (💼📈📰🧩📜❓), panel (🖨 ⬇ ▶ ■ 👁), toasty (✔ ✖) → jeden zestaw ikon liniowych (lucide), 16–18 px, kreska 1,5.
- Etykiety WIELKIMI LITERAMI z rozstrzeleniem (NEWSY, KURSY, MIESIĄC 1 · 1/3, DO KOŃCA TURY, OBLIGACJE, nagłówki tabel) → zdania zwykłe.
- Nagłówki 700–800 → wagi 400–500 (600 rzadko), hierarchia rozmiarem i kolorem.
- Za dużo kolorów naraz: żółty, czerwony „Zakończ turę”, turkusowy zegar miesiąca, zielony pasek „Handel otwarty” → jeden akcent + stonowane kolory znaczeniowe (zielony/czerwony tylko dla zmian).
- Wielki żółty „Skąd się wzięło moje saldo?” krzyczy mocniej niż wartość portfela → przycisk drugorzędny.
- Toasty w panelu nakładają się na tabelę portfeli → jeden toast naraz, w rogu.
- Projektor: ucięte nazwy aktywów („Śledzie do na…”, „Indeks CH…”), myślniki zamiast zmian → nazwy w pełni, zmiana ▲▼ %.
- Logowanie: szablonowa wycentrowana karta → coś z charakteru gry (bez nowej dekoracji).
- Siatka 4 px, równe wysokości wierszy, liczby `tabular-nums`, promienie zagnieżdżone (kontrolki 8–10, karty 12–16).
- Ruch: bez pulsowania i `transition-all`; jedna krzywa `cubic-bezier(0.22, 1, 0.36, 1)`.

Szczegółowe wartości: skill „unslop” (tokens: ramp „warm”, rozmiary, promienie, ruch).

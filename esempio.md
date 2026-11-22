---
title: Esempio
---

# Crash Course Electronics: da dove partire su Mac

Tutto il materiale per seguire il corso, con il **sostituto Mac** dove il corso usa programmi solo Windows. Il libro di testo è già in cartella[^libro]; per aprire un file premi <kbd>⌘</kbd> <kbd>O</kbd>. Le pagine ufficiali sono su [KiCad](https://www.kicad.org) e [LTspice](https://www.analog.com/ltspice).

## Quando il corso dice X, tu usi Y

Il corso è pensato per Windows. Su Mac quasi tutto ha un sostituto gratuito; l'unica cosa da installare è Octave.

| Il corso dice | Sezione | Tu usi | Stato |
|---|---|---|---|
| SPICE (simulazione) | 3 | LTspice | installato |
| MATLAB / Octave | 4 | Octave | da installare |
| Proteus, analogico | 4 | LTspice, ridisegnando | installato |
| Proteus, digitale | 5 | Digital (chip 74xx) | in `BASE/` |
| CircuitMaker | 7 | KiCad | installato |

> [!WARNING]
> Il chip `4051` (multiplexer analogico) **non c'è** nella libreria di Digital: usa il multiplexer generico, oppure fai quel circuito in LTspice.

## Il giro di ogni lezione

Ogni circuito fa lo stesso percorso: lo guardi nel video, lo simuli, lo disegni e alla fine lo mandi a produrre.

```mermaid
flowchart LR
  A[Video] --> B{Circuito?}
  B -->|analogico| C[LTspice]
  B -->|digitale| D[Digital]
  C --> E[KiCad]
  D --> E
  E --> F[Gerber] --> G((Produttore))
```

## La prima formula

Un condensatore che si carica attraverso una resistenza segue una curva esponenziale. Il numero che conta è τ, la costante di tempo:

$$
V(t) = V_0\left(1 - e^{-t/RC}\right) \qquad \tau = RC
$$

Dopo $5\tau$ il condensatore è carico al 99%.

| R | C | τ = RC | 5τ |
|---|---|---|---|
| 10 kΩ | 100 µF | 1,00 s | 5,00 s |
| 4,7 kΩ | 10 µF | 47,0 ms | 235 ms |
| 220 Ω | 470 µF | 103 ms | 517 ms |
| 1 MΩ | 1 µF | 1,00 s | 5,00 s |

### Provarlo in Octave

Lo script del corso è `RC_Charging_01.m`:

```matlab
% carica di un condensatore da 5 V
R = 10e3;  C = 100e-6;
tau = R * C;
t = linspace(0, 5*tau, 500);
v = 5 * (1 - exp(-t / tau));
plot(t, v); grid on
```

```bash
# una volta sola, circa 10 minuti
brew install octave
```

## Prima della lezione 1

- [x] Scaricare il materiale
- [x] Convertire gli 8 PCB in KiCad
- [ ] Installare Octave
- [ ] Guardare la lezione 1 con il libro aperto

> Ciò che non so creare, non lo capisco.
>
> — Richard Feynman

## Le cartelle

1. **Inizia qui**: outline, study guide, lista componenti.
2. **Libro e datasheet**: il libro e 115 datasheet.
   - i datasheet hanno il nome del chip, es. `74LS93.pdf`
   - 2 white paper a parte
3. **Simulazioni**: Proteus originali, Octave, Excel.

> [!TIP]
> In Digital i chip 74xx stanno in **Libreria → DIL Chips → 74xx**.

#### Lasciati fuori

I programmi Windows del CD del libro, l'IDE del microcontrollore SX e l'emulatore della console XGS.

---

[^libro]: È in `2_Libro_e_datasheet/Libro_di_testo.pdf`.

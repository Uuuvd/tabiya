// Starting points for the builder. Each is a move order; the database supplies everything after it.
export const STARTERS = [
  ['w', 'King’s Pawn, all replies', 'e4'],
  ['w', 'Italian Game', 'e4 e5 Nf3 Nc6 Bc4'],
  ['w', 'Ruy Lopez', 'e4 e5 Nf3 Nc6 Bb5'],
  ['w', 'Queen’s Gambit', 'd4 d5 c4'],
  ['w', 'Catalan', 'd4 Nf6 c4 e6 g3'],
  ['w', 'London System', 'd4 d5 Bf4'],
  ['w', 'English Opening', 'c4'],
  ['b', 'Sicilian Najdorf', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'],
  ['b', 'French Defence', 'e4 e6'],
  ['b', 'Caro-Kann Defence', 'e4 c6'],
  ['b', 'Open Games, 1…e5', 'e4 e5'],
  ['b', 'Nimzo-Indian', 'd4 Nf6 c4 e6 Nc3 Bb4'],
  ['b', 'King’s Indian', 'd4 Nf6 c4 g6 Nc3 Bg7'],
  ['b', 'Slav Defence', 'd4 d5 c4 c6'],
].map(([color, name, line]) => ({ color, name, line: line.split(' ') }));

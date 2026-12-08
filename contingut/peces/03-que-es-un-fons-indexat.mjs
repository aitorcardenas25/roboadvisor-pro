export default function peca() {
  return {
    serie: 'Conceptes en 1 minut',
    diapositives: [
      { tipus: 'portada', titol: 'Què és un fons indexat?', sub: 'Explicat sense paraules rares.' },
      { tipus: 'text', titol: 'Un índex és una llista', text: 'Per exemple, l\'índex **MSCI World** és una llista d\'unes **1.300 empreses grans** de 23 països desenvolupats.' },
      { tipus: 'text', titol: 'Un fons indexat copia la llista', text: 'Inverteix en les mateixes empreses, en la mateixa proporció. Ningú tria quines pujaran: simplement **segueix el mercat**.' },
      { tipus: 'llista', titol: 'Per què agrada tant', punts: [
        '**Comissions baixes**, perquè no hi ha un equip triant empreses.',
        '**Diversificació**: amb un sol producte tens centenars d\'empreses.',
        '**Senzill d\'entendre** i de seguir.',
      ] },
      { tipus: 'llista', titol: 'El que cal saber', punts: [
        'Si el mercat cau, el fons cau. **No et protegeix de les caigudes.**',
        'No és el mateix un fons indexat que un ETF: els ETF cotitzen en borsa i fiscalment funcionen diferent.',
        'Té sentit a llarg termini, no per a diners que necessitaràs aviat.',
      ] },
      { tipus: 'tancament', titol: 'Un fons indexat és la manera més simple de "comprar el mercat".', fonts: 'MSCI (fitxa de l\'índex MSCI World)' },
    ],
    text: `Un fons indexat copia una llista d'empreses (un índex) en lloc d'intentar triar les que pujaran.

Per això sol tenir comissions baixes i molta diversificació. Però si el mercat cau, el fons també cau.

Contingut educatiu. No és una recomanació d'inversió.

#financesencatala #fonsindexats #inversio #finances #aprendreainvertir`,
  };
}
